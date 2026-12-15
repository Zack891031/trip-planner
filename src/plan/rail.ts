import { distanceKm } from '../geo';

/**
 * 內建的日本鐵路網（public/rail.json，由 scripts/build-rail.mjs 從「駅データ.jp」產生），
 * 用來估算「搭電車」實際要多久、搭哪條線、在哪轉車、車票大約多少。
 *
 * 沒有時刻表，所以時間是估的：
 * - 每種路線有平均速度和每站停車時間；快速、急行用「只停轉乘站」的捷徑表示
 * - 上車要等車（都市路線約 4–6 分、郊區約 12 分），轉車另外走 2 分鐘
 * - 從景點走到車站（2 公里內），遠一點就當作搭公車過去
 */

type RawLine = [name: string, cat: number, op: number, urban: number, seqs: number[][]];
export interface RailData {
  v: number;
  source: string;
  lines: RawLine[];
  st: [name: string, lat: number, lng: number, group: number][];
  near: number[];
}

/** 路線種類：0 新幹線、1 JR、2 私鐵、3 地下鐵、4 單軌・新交通、5 路面電車、6 纜車 */
const CAT = [
  { v: 240, dwell: 0.5, exp: 0, wait: [10, 10] },
  { v: 55, dwell: 0.6, exp: 105, wait: [12, 6] },
  { v: 50, dwell: 0.5, exp: 80, wait: [12, 5] },
  { v: 36, dwell: 0.4, exp: 0, wait: [6, 4] },
  { v: 30, dwell: 0.4, exp: 0, wait: [7, 5] },
  { v: 15, dwell: 0.3, exp: 0, wait: [8, 6] },
  { v: 8, dwell: 0, exp: 0, wait: [10, 10] },
];
/**
 * 搜尋時上新幹線多算的「代價」（分鐘，不算進顯示的時間）：票貴很多，短程（京都→大阪）一般人不會搭
 */
const BOARD_EXTRA = [25, 0, 0, 0, 0, 0, 0];
/** 軌道比兩站之間的直線長一點 */
const TRACK = 1.05;
/** 走路：實際路線約直線的 1.3 倍，時速 4.5 公里 */
const walkMin = (km: number) => ((km * 1.3) / 4.5) * 60;
/** 公車：等車 10 分，市區時速約 15 公里 */
const busMin = (km: number) => 10 + ((km * 1.3) / 15) * 60;
/** 最多找幾分鐘內的路線 */
const LIMIT = 360;

/** 邊的種類 */
const Kind = { Ride: 0, Alight: 1, Board: 2, Walk: 3 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

interface Net {
  data: RailData;
  /** 車站數（一條路線上的一站算一個） */
  n: number;
  /** 車站群組數（同一個車站的不同路線） */
  g: number;
  lineOf: Int32Array;
  groupOf: Int32Array;
  hubLat: Float32Array;
  hubLng: Float32Array;
  hubName: string[];
  /** 鄰接表（CSR） */
  off: Int32Array;
  to: Int32Array;
  w: Float32Array;
  km: Float32Array;
  kind: Uint8Array;
  stops: Uint16Array;
  grid: Map<string, number[]>;
}

let net: Net | null = null;
let loading: Promise<boolean> | null = null;

export const railReady = () => net !== null;
export const railSource = () => net?.data.source ?? null;

/** 背景載入鐵路網；載入失敗（離線又沒快取）就繼續用直線距離估算 */
export function loadRail(): Promise<boolean> {
  if (net) return Promise.resolve(true);
  loading ??= fetch(new URL('rail.json', document.baseURI))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d: RailData) => {
      setRailData(d);
      return true;
    })
    .catch(() => {
      loading = null;
      return false;
    });
  return loading;
}

const CELL = 0.02;
const cellKey = (lat: number, lng: number) => `${Math.floor(lat / CELL)},${Math.floor(lng / CELL)}`;

export function setRailData(data: RailData) {
  const n = data.st.length;
  const g = data.st.reduce((m, s) => Math.max(m, s[3]), -1) + 1;
  const lineOf = new Int32Array(n).fill(-1);
  const groupOf = new Int32Array(n);
  const hubLat = new Float32Array(g);
  const hubLng = new Float32Array(g);
  const hubCount = new Int32Array(g);
  const hubName: string[] = new Array(g);
  const lat = (i: number) => data.st[i][1] / 1e5;
  const lng = (i: number) => data.st[i][2] / 1e5;
  data.st.forEach(([name, la, ln, gr], i) => {
    groupOf[i] = gr;
    hubLat[gr] += la / 1e5;
    hubLng[gr] += ln / 1e5;
    hubCount[gr]++;
    hubName[gr] ??= name;
  });
  for (let k = 0; k < g; k++) {
    hubLat[k] /= hubCount[k] || 1;
    hubLng[k] /= hubCount[k] || 1;
  }
  data.lines.forEach((l, li) => l[4].forEach((seq) => seq.forEach((i) => lineOf[i] === -1 && (lineOf[i] = li))));

  const edges: { from: number; to: number; w: number; km: number; kind: Kind; stops: number }[] = [];
  const add = (a: number, b: number, w: number, km: number, kind: Kind, stops = 0, both = true) => {
    edges.push({ from: a, to: b, w, km, kind, stops });
    if (both) edges.push({ from: b, to: a, w, km, kind, stops });
  };
  const segKm = (a: number, b: number) => distanceKm({ lat: lat(a), lng: lng(a) }, { lat: lat(b), lng: lng(b) }) * TRACK;

  data.lines.forEach(([, cat, , , seqs]) => {
    const c = CAT[cat];
    for (const seq of seqs) {
      const km = seq.slice(1).map((id, i) => segKm(seq[i], id));
      km.forEach((d, i) => add(seq[i], seq[i + 1], c.dwell + (d / c.v) * 60, d, Kind.Ride, 1));
      if (!c.exp) continue;
      // 快速、急行：只停「可以轉乘的車站」和終點
      const major = seq.map((id, i) => i === 0 || i === seq.length - 1 || hubCount[groupOf[id]] > 1);
      let p = 0;
      for (let q = 1; q < seq.length; q++) {
        if (!major[q]) continue;
        if (q - p >= 3) {
          const d = km.slice(p, q).reduce((s, x) => s + x, 0);
          add(seq[p], seq[q], 1 + (d / c.exp) * 60, d, Kind.Ride, q - p);
        }
        p = q;
      }
    }
  });
  // 下車、上車（上車要等車＋站內走一段）
  for (let i = 0; i < n; i++) {
    if (lineOf[i] < 0) continue;
    const [, cat, , urban] = data.lines[lineOf[i]];
    add(i, n + groupOf[i], 0, 0, Kind.Alight, 0, false);
    add(n + groupOf[i], i, CAT[cat].wait[urban] + 2 + BOARD_EXTRA[cat], 0, Kind.Board, 0, false);
  }
  // 走路轉乘到附近的其他車站
  for (let k = 0; k < data.near.length; k += 3) {
    const [a, b, m] = [data.near[k], data.near[k + 1], data.near[k + 2]];
    add(n + groupOf[a], n + groupOf[b], walkMin(m / 1000) + 1, m / 1000, Kind.Walk);
  }

  const total = n + g;
  const off = new Int32Array(total + 1);
  for (const e of edges) off[e.from + 1]++;
  for (let i = 0; i < total; i++) off[i + 1] += off[i];
  const fill = off.slice(0, total);
  const to = new Int32Array(edges.length);
  const w = new Float32Array(edges.length);
  const kmArr = new Float32Array(edges.length);
  const kind = new Uint8Array(edges.length);
  const stops = new Uint16Array(edges.length);
  for (const e of edges) {
    const j = fill[e.from]++;
    to[j] = e.to;
    w[j] = e.w;
    kmArr[j] = e.km;
    kind[j] = e.kind;
    stops[j] = e.stops;
  }

  const grid = new Map<string, number[]>();
  for (let k = 0; k < g; k++) {
    if (!hubCount[k]) continue;
    const key = cellKey(hubLat[k], hubLng[k]);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(k);
  }
  net = { data, n, g, lineOf, groupOf, hubLat, hubLng, hubName, off, to, w, km: kmArr, kind, stops, grid };
  trees.clear();
  pairs.clear();
}

interface Access {
  hub: number;
  km: number;
  minutes: number;
  bus: boolean;
}

/** 這個地點附近可以走路（2 公里內）或搭公車（5 公里內）到的車站 */
function accessFrom(p: { lat: number; lng: number }): Access[] {
  const N = net!;
  const [y, x] = [Math.floor(p.lat / CELL), Math.floor(p.lng / CELL)];
  const found: { hub: number; km: number }[] = [];
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++)
      for (const hub of N.grid.get(`${y + dy},${x + dx}`) ?? []) {
        const km = distanceKm(p, { lat: N.hubLat[hub], lng: N.hubLng[hub] });
        if (km <= 5) found.push({ hub, km });
      }
  return found
    .sort((a, b) => a.km - b.km)
    .slice(0, 12)
    .map(({ hub, km }) => {
      const walk = km <= 2 ? walkMin(km) : Infinity;
      const bus = km > 1.5 ? busMin(km) : Infinity;
      return { hub, km, minutes: Math.min(walk, bus), bus: bus < walk };
    });
}

interface Tree {
  dist: Float64Array;
  prev: Int32Array;
  start: Map<number, Access>;
}
const trees = new Map<string, Tree>();
const pairs = new Map<string, RailRoute | null>();
const keyOf = (p: { lat: number; lng: number }) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

/** 從一個地點出發，到每個車站最快要多久（Dijkstra） */
function treeFrom(p: { lat: number; lng: number }): Tree {
  const key = keyOf(p);
  const hit = trees.get(key);
  if (hit) {
    trees.delete(key);
    trees.set(key, hit);
    return hit;
  }
  const N = net!;
  const total = N.n + N.g;
  const dist = new Float64Array(total).fill(Infinity);
  const prev = new Int32Array(total).fill(-1);
  const start = new Map<number, Access>();
  const heap = new Heap();
  for (const a of accessFrom(p)) {
    const node = N.n + a.hub;
    if (a.minutes < dist[node]) {
      dist[node] = a.minutes;
      start.set(a.hub, a);
      heap.push(a.minutes, node);
    }
  }
  while (heap.size) {
    const [d, u] = heap.pop();
    if (d > dist[u] || d > LIMIT) continue;
    for (let e = N.off[u]; e < N.off[u + 1]; e++) {
      const v = N.to[e];
      const nd = d + N.w[e];
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = e;
        heap.push(nd, v);
      }
    }
  }
  const tree = { dist, prev, start };
  trees.set(key, tree);
  if (trees.size > 60) trees.delete(trees.keys().next().value!);
  return tree;
}

export type RailStep =
  | { t: 'walk' | 'bus'; minutes: number; km: number; to?: string }
  | { t: 'ride'; line: string; from: string; to: string; stops: number; minutes: number; wait: number; km: number; cat: number; op: number };
export type RideStep = Extract<RailStep, { t: 'ride' }>;

export interface RailRoute {
  minutes: number;
  /** 每人的車票（日圓，估算） */
  yen: number;
  walkKm: number;
  steps: RailStep[];
}

/** 一段路每家業者各收多少（日圓，每人）；bus = 公車 */
export interface FarePart {
  op: number;
  cat: number;
  yen: number;
  bus?: boolean;
}

/** 每個業者分開收費：同一家連續搭算一次，JR 含新幹線（加特急費） */
export function fareParts(steps: RailStep[]): FarePart[] {
  const parts: FarePart[] = [];
  let i = 0;
  while (i < steps.length) {
    const s = steps[i];
    if (s.t === 'bus') {
      parts.push({ op: -1, cat: -1, yen: 230, bus: true });
      i++;
      continue;
    }
    if (s.t !== 'ride') {
      i++;
      continue;
    }
    let km = 0;
    let shinkansen = 0;
    const { op, cat } = s;
    while (i < steps.length && (steps[i].t === 'walk' || (steps[i] as { op?: number }).op === op)) {
      const x = steps[i];
      if (x.t === 'ride') {
        km += x.km;
        if (x.cat === 0) shinkansen += x.km;
      }
      i++;
      // 業者之間走路轉乘要另外買票
      if (x.t === 'walk') break;
    }
    const yen =
      op === 0
        ? (km <= 50 ? 150 + 10 * km : 650 + 17 * (km - 50)) + (shinkansen ? 1500 + 9 * shinkansen : 0)
        : cat === 3
          ? Math.min(390, 170 + 22 * km)
          : cat === 4
            ? Math.min(600, 200 + 18 * km)
            : cat === 5
              ? 230
              : cat === 6
                ? 500
                : 150 + 7 * km;
    parts.push({ op, cat, yen: Math.round(yen / 10) * 10 });
  }
  return parts;
}

const fare = (steps: RailStep[]) => fareParts(steps).reduce((s, p) => s + p.yen, 0);

/** 把最短路徑整理成「走到 A 站 → 搭 X 線到 B 站 → 轉 Y 線 → …」 */
function stepsTo(tree: Tree, endHub: number, egress: Access): RailStep[] | null {
  const N = net!;
  const path: number[] = [];
  let v = N.n + endHub;
  while (tree.prev[v] >= 0) {
    const e = tree.prev[v];
    path.push(e);
    // 這條邊的起點：鄰接表裡 off[u] <= e < off[u + 1] 的 u
    let lo = 0;
    let hi = N.n + N.g;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (N.off[mid + 1] <= e) lo = mid + 1;
      else hi = mid;
    }
    v = lo;
  }
  const first = tree.start.get(v - N.n);
  if (!first) return null;
  path.reverse();
  const steps: RailStep[] = [];
  const name = (i: number) => N.data.st[i][0];
  steps.push({ t: first.bus ? 'bus' : 'walk', minutes: first.minutes, km: first.km, to: N.hubName[first.hub] });
  let ride: RideStep | null = null;
  for (const e of path) {
    const next = N.to[e];
    if (N.kind[e] === Kind.Board) {
      const [line, cat, op] = N.data.lines[N.lineOf[next]];
      const wait = N.w[e] - BOARD_EXTRA[cat];
      ride = { t: 'ride', line, from: name(next), to: name(next), stops: 0, minutes: wait, wait, km: 0, cat, op };
    } else if (N.kind[e] === Kind.Ride && ride) {
      ride.stops += N.stops[e];
      ride.minutes += N.w[e];
      ride.km += N.km[e];
      ride.to = name(next);
    } else if (N.kind[e] === Kind.Alight && ride) {
      steps.push(ride);
      ride = null;
    } else if (N.kind[e] === Kind.Walk) {
      steps.push({ t: 'walk', minutes: N.w[e], km: N.km[e], to: N.hubName[next - N.n] });
    }
  }
  if (!steps.some((s) => s.t === 'ride')) return null;
  steps.push({ t: egress.bus ? 'bus' : 'walk', minutes: egress.minutes, km: egress.km });
  return steps;
}

/** A 到 B 搭電車（含走到車站、等車、轉乘）怎麼走；鐵路網還沒載入或附近沒有車站就回傳 null */
export function railRoute(a: { lat: number; lng: number }, b: { lat: number; lng: number }): RailRoute | null {
  if (!net) return null;
  const key = `${keyOf(a)}>${keyOf(b)}`;
  if (pairs.has(key)) return pairs.get(key)!;
  const tree = treeFrom(a);
  const N = net;
  const ends = accessFrom(b)
    .map((x) => ({ x, total: tree.dist[N.n + x.hub] + x.minutes }))
    .filter((c) => Number.isFinite(c.total))
    .sort((p, q) => p.total - q.total);
  let out: RailRoute | null = null;
  for (const { x } of ends.slice(0, 6)) {
    const steps = stepsTo(tree, x.hub, x);
    if (!steps) continue;
    out = {
      minutes: Math.round(steps.reduce((s, st) => s + st.minutes, 0)),
      yen: fare(steps),
      walkKm: steps.reduce((s, st) => s + (st.t === 'walk' ? st.km * 1.3 : 0), 0),
      steps,
    };
    break;
  }
  pairs.set(key, out);
  if (pairs.size > 20000) pairs.clear();
  return out;
}

/** 二元堆積（最小堆） */
class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const { k, v } = this;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): [number, number] {
    const { k, v } = this;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}
