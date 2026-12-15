import type { Spot, Trip } from '../types';
import { distanceKm } from '../geo';
import { mentionCount } from '../components/SpotInfo';
import { PACE, closedWeekdays, dayInfos, legBetween, type DayInfo } from './time';
import { computeDay, orderDay } from './schedule';

/** 一個景點大約佔用多少分鐘（停留 + 平均交通） */
const loadOf = (s: Spot, mult: number) => s.stayMinutes * mult + 20;

/** 一天扣掉吃飯後真正能逛的分鐘數 */
function capacityOf(d: DayInfo) {
  let cap = d.end - d.start;
  if (d.start < 13 * 60 && d.end > 12 * 60 + 30) cap -= 60;
  if (d.end >= 19 * 60) cap -= 75;
  return Math.max(0, cap);
}

/** 點到一群點的距離：到最近那個成員（沿著一條街分布的景點也能串在一起） */
const distTo = (s: Spot, group: Spot[]) => Math.min(...group.map((g) => distanceKm(s, g)));

const centroid = (g: Spot[]) => ({ lat: g.reduce((a, s) => a + s.lat, 0) / g.length, lng: g.reduce((a, s) => a + s.lng, 0) / g.length });

/** 從最邊緣的點開始，往旁邊抓最近的點，直到這天塞滿 */
function grow(pool: Spot[], cap: number, mult: number, start: Spot[] = []): Spot[] {
  if (!pool.length) return [];
  let group: Spot[];
  let load: number;
  if (start.length) {
    // 這天已經有固定的景點：從它們旁邊開始抓
    group = [...start];
    load = loadSum(start, mult);
  } else {
    const c = centroid(pool);
    const seed = pool.reduce((a, b) => (distanceKm(b, c) > distanceKm(a, c) ? b : a));
    group = [seed];
    load = loadOf(seed, mult);
  }
  for (;;) {
    const cands = pool
      .filter((s) => !group.includes(s))
      .map((s) => ({ s, d: distTo(s, group) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    // 太遠的（例如京都跟大阪）不要排在同一天
    const pick = cands.find(({ s, d }) => d <= 12 && load + loadOf(s, mult) + legBetween(group[group.length - 1], s).minutes <= cap);
    if (!pick) break;
    group.push(pick.s);
    load += loadOf(pick.s, mult) + legBetween(group[group.length - 2], pick.s).minutes - 20;
  }
  return group.slice(start.length);
}

function loadSum(g: Spot[], mult: number) {
  return g.reduce((a, s) => a + loadOf(s, mult), 0);
}

/** 這一群景點排在這天，有幾個剛好公休 */
const conflicts = (g: Spot[], d: DayInfo) => (d.date ? g.filter((s) => closedWeekdays(s.closedDays).days.has(d.date!.getDay())).length : 0);

/**
 * 自動排行程：
 * 1. 必去景點依地理位置分群，每天一群（先排可以玩整天的日子，抵達日與回程日時間短，最後才排）
 * 2. 放不下的必去景點塞到最近的那天（會顯示超時）
 * 3. 空出來的日子與剩餘時間，用「可去」景點補上（被越多文章推薦的優先）
 * 4. 時間長度相近的日子互換，避開公休日
 * 5. 每天各自排出最順的順序
 */
export function buildPlan(spots: Spot[], trip: Trip, pins: Pins = {}): string[][] {
  const infos = dayInfos(trip);
  // 天數變少時，固定在已經不存在那天的景點就不算固定了
  prepare(spots, Object.fromEntries(Object.entries(pins).filter(([, d]) => d < infos.length)));
  const mult = PACE[trip.pace].stay;
  const caps = infos.map(capacityOf);
  // 固定的景點先放進它的那天
  const groups: Spot[][] = infos.map((_, i) => spots.filter((s) => pinned.has(s) && pins[s.id] === i));

  const buildOrder = infos.map((d) => d.index).sort((a, b) => caps[b] - caps[a]);

  let must = spots.filter((s) => s.status === 'must' && !pinned.has(s));
  for (const i of buildOrder) {
    if (!must.length) break;
    if (caps[i] < 60) continue;
    groups[i].push(...grow(must, caps[i], mult, groups[i]));
    must = must.filter((s) => !groups[i].includes(s));
  }
  // 放不下的必去：放到最近、還算有空的那天
  for (const s of must) {
    let best = -1;
    let bestScore = Infinity;
    groups.forEach((g, i) => {
      if (caps[i] < 60 && infos.length > 1) return;
      const over = Math.max(0, loadSum(g, mult) + loadOf(s, mult) - caps[i]);
      const score = (g.length ? distTo(s, g) : 8) * 10 + over;
      if (score < bestScore) [best, bestScore] = [i, score];
    });
    groups[Math.max(0, best)].push(s);
  }

  // 可去：先補空的日子，再補有剩餘時間的日子
  let maybe = spots
    .filter((s) => s.status === 'maybe' && !pinned.has(s))
    .sort((a, b) => mentionCount(b) - mentionCount(a) || a.stayMinutes - b.stayMinutes);
  for (const i of buildOrder) {
    if (groups[i].length || caps[i] < 60 || !maybe.length) continue;
    groups[i] = grow(maybe, caps[i], mult);
    maybe = maybe.filter((s) => !groups[i].includes(s));
  }
  for (const s of maybe) {
    let best = -1;
    let bestD = 4; // 距離 4 公里以內才順路
    groups.forEach((g, i) => {
      if (!g.length) return;
      const d = distTo(s, g);
      if (d < bestD && loadSum(g, mult) + loadOf(s, mult) <= caps[i]) [best, bestD] = [i, d];
    });
    if (best >= 0) groups[best].push(s);
  }

  // 避開公休：容量差不多的兩天互換整群
  for (let pass = 0; pass < 3; pass++) {
    for (let a = 0; a < groups.length; a++) {
      for (let b = a + 1; b < groups.length; b++) {
        if (Math.abs(caps[a] - caps[b]) > 60 || hasPin(groups[a]) || hasPin(groups[b])) continue;
        const now = conflicts(groups[a], infos[a]) + conflicts(groups[b], infos[b]);
        const swapped = conflicts(groups[b], infos[a]) + conflicts(groups[a], infos[b]);
        if (swapped < now) [groups[a], groups[b]] = [groups[b], groups[a]];
      }
    }
  }

  const ordered = groups.map((g, i) => orderDay(g, infos[i], trip));
  const pool = spots.filter((s) => s.status === 'maybe' && !ordered.some((g) => g.includes(s)));
  const balanced = balance(ordered, pool, infos, trip).map((g, i) => orderDay(g, infos[i], trip));
  return chain(balanced, infos, trip).map((g, i) => orderDay(g, infos[i], trip).map((s) => s.id));
}

/** 走路就到的距離：這麼近的景點應該排在同一天 */
const WALKABLE_KM = 1.2;
/** 每個景點走路就到的其他景點（buildPlan 開始時算好） */
let neighbors = new Map<Spot, Spot[]>();
/** 使用者固定在某一天的景點：重新排也不會被移走 */
let pinned = new Set<Spot>();
const hasPin = (g: Spot[]) => g.some((s) => pinned.has(s));

/** 景點 id → 固定在第幾天（從 0 算） */
export type Pins = Record<string, number>;

function prepare(spots: Spot[], pins: Pins) {
  neighbors = new Map();
  const going = spots.filter((s) => s.status === 'must' || s.status === 'maybe');
  for (const s of going) neighbors.set(s, going.filter((o) => o !== s && distanceKm(o, s) <= WALKABLE_KM));
  pinned = new Set(going.filter((s) => pins[s.id] !== undefined));
}

/** 出門一天的固定成本（約等於來回飯店的分鐘數） */
const COMMUTE = 60;

/** 各種步調下，一天的疲勞度希望不要超過多少 */
const FATIGUE_TARGET = { relaxed: 45, normal: 62, packed: 78 } as const;

/**
 * 一天的成本：交通時間 + 懲罰（超時、關門、公休、時段不合）
 * + 疲勞的平方（讓每天累的程度平均）+ 超過步調目標的疲勞
 */
function dayCost(g: Spot[], info: DayInfo, trip: Trip) {
  if (!g.length) return 0;
  const r = computeDay(g, info, trip);
  const over = Math.max(0, r.score - FATIGUE_TARGET[trip.pace]);
  // 走路就到的景點被拆到不同天：之後還要特地再跑一趟
  const split = g.reduce((t, s) => t + (neighbors.get(s) ?? []).filter((n) => !g.includes(n)).length, 0);
  // 每多出門一天，就多一趟「飯店 → 景點區 → 飯店」的通勤：附近的景點不要拆成好幾天、每天只去一個
  return COMMUTE + split * 30 + r.travelMin + r.penalty + 0.02 * r.score ** 2 + 4 * over + r.yen / 50;
}

/** 排進行程的「可去」景點有多少價值（越多文章推薦越值得去） */
const maybeValue = (s: Spot) => 80 + 30 * mentionCount(s);

/** 拿掉景點後重新排順序（景點不多時才做，避免太慢） */
const tidy = (g: Spot[], info: DayInfo, trip: Trip) => (g.length <= 8 ? orderDay(g, info, trip) : g);

/** 把景點插到這天最好的位置 */
function bestInsert(g: Spot[], s: Spot, info: DayInfo, trip: Trip) {
  let best = [...g, s];
  let bestC = dayCost(best, info, trip);
  for (let k = 0; k < g.length; k++) {
    const t = [...g.slice(0, k), s, ...g.slice(k)];
    const c = dayCost(t, info, trip);
    if (c < bestC) [best, bestC] = [t, c];
  }
  return { list: best, cost: bestC };
}

/**
 * 平衡各天：反覆嘗試「把一個景點換到別天」「兩天互換一個景點」「把可去景點加進來或拿掉」，
 * 只要整體成本變低就採用。跨城市的移動會大幅增加交通時間，所以自然不會被選上。
 */
function balance(groups: Spot[][], pool: Spot[], infos: DayInfo[], trip: Trip): Spot[][] {
  const g = groups.map((x) => [...x]);
  const cost = g.map((x, i) => dayCost(x, infos[i], trip));
  const usable = infos.map((d) => d.end - d.start >= 60);
  let rest = [...pool];
  const deadline = performance.now() + 400;
  for (let pass = 0, improved = true; improved && pass < 40 && performance.now() < deadline; pass++) {
    improved = false;
    for (let a = 0; a < g.length; a++) {
      for (const s of [...g[a]]) {
        // 這一輪前面的步驟可能已經把它移走了；固定的不動
        if (!g[a].includes(s) || pinned.has(s)) continue;
        const fromList = tidy(g[a].filter((x) => x !== s), infos[a], trip);
        const fromCost = dayCost(fromList, infos[a], trip);
        // 移到別天
        let best: { b: number; list: Spot[]; cost: number; gain: number } | null = null;
        for (let b = 0; b < g.length; b++) {
          if (b === a || !usable[b]) continue;
          const ins = bestInsert(g[b], s, infos[b], trip);
          const gain = cost[a] + cost[b] - fromCost - ins.cost;
          if (gain > 1 && (!best || gain > best.gain)) best = { b, list: ins.list, cost: ins.cost, gain };
        }
        // 可去景點：拿掉是否更好
        if (s.status === 'maybe') {
          const gain = cost[a] - fromCost - maybeValue(s);
          if (gain > 1 && (!best || gain > best.gain)) best = { b: -1, list: [], cost: 0, gain };
        }
        if (!best) continue;
        g[a] = fromList;
        cost[a] = fromCost;
        if (best.b >= 0) {
          g[best.b] = best.list;
          cost[best.b] = best.cost;
        } else rest.push(s);
        improved = true;
      }
    }
    // 還沒排進去的可去景點：加進來是否值得
    for (const s of [...rest]) {
      let best: { b: number; list: Spot[]; cost: number; gain: number } | null = null;
      for (let b = 0; b < g.length; b++) {
        if (!usable[b]) continue;
        const ins = bestInsert(g[b], s, infos[b], trip);
        const gain = maybeValue(s) - (ins.cost - cost[b]);
        if (gain > 1 && (!best || gain > best.gain)) best = { b, list: ins.list, cost: ins.cost, gain };
      }
      if (!best) continue;
      g[best.b] = best.list;
      cost[best.b] = best.cost;
      rest = rest.filter((x) => x !== s);
      improved = true;
    }
    // 兩天互換一個景點
    for (let a = 0; a < g.length; a++) {
      for (let b = a + 1; b < g.length; b++) {
        if (!usable[a] || !usable[b]) continue;
        // 每換一次就重新從頭找，避免拿到已經換走的景點
        for (let swapped = true; swapped; ) {
          swapped = false;
          search: for (const x of g[a]) {
            if (pinned.has(x)) continue;
            for (const y of g[b]) {
              if (pinned.has(y)) continue;
              const na = bestInsert(tidy(g[a].filter((s) => s !== x), infos[a], trip), y, infos[a], trip);
              const nb = bestInsert(tidy(g[b].filter((s) => s !== y), infos[b], trip), x, infos[b], trip);
              if (cost[a] + cost[b] - na.cost - nb.cost > 1) {
                [g[a], g[b], cost[a], cost[b]] = [na.list, nb.list, na.cost, nb.cost];
                improved = swapped = true;
                break search;
              }
            }
          }
        }
      }
    }
  }
  return g;
}

/**
 * 調整整天的先後順序：時間一樣長的日子可以互換，讓同一區的日子排在一起
 * （例如京都的幾天連著、大阪的幾天連著），住宿比較不用換來換去。
 * 互換時一併考慮公休日與時段（dayCost 會隨星期幾改變）。
 */
function chain(groups: Spot[][], infos: DayInfo[], trip: Trip): Spot[][] {
  const g = [...groups];
  const span = infos.map((d) => d.end - d.start);
  const center = (x: Spot[]) => (x.length ? centroid(x) : null);
  const jump = (x: Spot[], y: Spot[]) => {
    const a = center(x);
    const b = center(y);
    return a && b ? distanceKm(a, b) * 3 : 0;
  };
  const total = () =>
    g.reduce((t, x, i) => t + dayCost(x, infos[i], trip) + (i > 0 ? jump(g[i - 1], x) : 0), 0);
  let cur = total();
  for (let pass = 0, improved = true; improved && pass < 20; pass++) {
    improved = false;
    for (let a = 0; a < g.length; a++) {
      for (let b = a + 1; b < g.length; b++) {
        if (span[a] !== span[b] || hasPin(g[a]) || hasPin(g[b])) continue;
        [g[a], g[b]] = [g[b], g[a]];
        const c = total();
        if (c < cur - 1) {
          cur = c;
          improved = true;
        } else [g[a], g[b]] = [g[b], g[a]];
      }
    }
  }
  return g;
}

/** 用來判斷旅行設定有沒有在排程後被改過 */
export const planKey = (t: Trip) => JSON.stringify([t.days, t.startDate, t.pace, t.arriveTime, t.leaveTime]);

/**
 * 行程已經排好之後，把新的必去、可去景點插進去：
 * 只找「插在哪一天、哪個位置成本增加最少」，原本的順序（包含手動調整過的）都不動。
 * 必去一定排進去；可去要值得（順路、不會太累）才排，不然留在「還沒排進去」。
 * 回傳新的每日 id，和每個景點排進第幾天（-1 = 沒排）。
 */
export function placeSpots(dayIds: string[][], fresh: Spot[], spots: Spot[], trip: Trip): { days: string[][]; placed: Map<string, number> } {
  prepare(spots, {});
  const byId = new Map(spots.map((s) => [s.id, s]));
  const infos = dayInfos(trip);
  const g = infos.map((_, i) => (dayIds[i] ?? []).map((id) => byId.get(id)).filter((s): s is Spot => !!s));
  const cost = g.map((x, i) => dayCost(x, infos[i], trip));
  const usable = infos.map((d) => d.end - d.start >= 60);
  const placed = new Map<string, number>();
  const order = [...fresh].sort((a, b) => (a.status === b.status ? mentionCount(b) - mentionCount(a) : a.status === 'must' ? -1 : 1));
  for (const s of order) {
    let best: { b: number; list: Spot[]; cost: number; delta: number } | null = null;
    for (let b = 0; b < g.length; b++) {
      if (!usable[b]) continue;
      const ins = bestInsert(g[b], s, infos[b], trip);
      const delta = ins.cost - cost[b];
      if (!best || delta < best.delta) best = { b, list: ins.list, cost: ins.cost, delta };
    }
    const worth = best && (s.status === 'must' || maybeValue(s) - best.delta > 1);
    if (best && worth) {
      g[best.b] = best.list;
      cost[best.b] = best.cost;
      placed.set(s.id, best.b);
    } else if (!best && s.status === 'must' && g.length) {
      g[0].push(s);
      placed.set(s.id, 0);
    } else placed.set(s.id, -1);
  }
  return { days: g.map((x) => x.map((s) => s.id)), placed };
}

/** 把一個景點插進指定那天最順的位置（空檔推薦「加進來」用） */
export function insertInto(dayIds: string[], s: Spot, day: number, spots: Spot[], trip: Trip): string[] {
  prepare(spots, {});
  const byId = new Map(spots.map((x) => [x.id, x]));
  const info = dayInfos(trip)[day];
  const g = dayIds.map((id) => byId.get(id)).filter((x): x is Spot => !!x && x.id !== s.id);
  return bestInsert(g, s, info, trip).list.map((x) => x.id);
}

/**
 * 整趟行程的成本（越低越好），用來比較兩種安排：
 * 每天的成本加總，沒排進去的必去扣很多分、可去扣它的價值。
 */
export function planCost(dayIds: string[][], spots: Spot[], trip: Trip) {
  prepare(spots, {});
  const byId = new Map(spots.map((s) => [s.id, s]));
  const infos = dayInfos(trip);
  const inPlan = new Set(dayIds.flat());
  let total = 0;
  infos.forEach((info, i) => {
    const g = (dayIds[i] ?? []).map((id) => byId.get(id)).filter((s): s is Spot => !!s);
    total += dayCost(g, info, trip);
  });
  for (const s of spots) {
    if (inPlan.has(s.id)) continue;
    if (s.status === 'must') total += 1000;
    else if (s.status === 'maybe') total += maybeValue(s);
  }
  return total;
}
