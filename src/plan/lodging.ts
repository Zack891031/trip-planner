import type { Spot } from '../types';
import { distanceKm } from '../geo';
import { AIRPORTS, HUBS, type Airport, type Stay } from './hubs';
import { legBetween } from './time';

/** 換飯店的成本：退房、搬行李、入住，大約等於多花 90 分鐘 */
const SWITCH_MIN = 90;

type P = { lat: number; lng: number };
const travel = (a: P, b: P) => legBetween(a, b).minutes;

export function nearestAirport(spots: P[]): Airport {
  if (!spots.length) return AIRPORTS[0];
  const c = { lat: spots.reduce((t, s) => t + s.lat, 0) / spots.length, lng: spots.reduce((t, s) => t + s.lng, 0) / spots.length };
  return AIRPORTS.filter((a) => !a.domestic).reduce((a, b) => (distanceKm(b, c) < distanceKm(a, c) ? b : a));
}

/** 去程降落、回程起飛的機場（可以不同） */
export interface Airports {
  arr: Airport;
  dep: Airport;
}

/** 機場到住宿：有直達交通的區域打 85 折 */
const airportLeg = (s: Stay, ap: Airport) => Math.round(travel(s, ap) * (s.direct?.includes(ap.code) ? 0.85 : 1));

/** 候選住宿：景點 25 公里內的住宿區域；某天的景點附近都沒有的話，用那天景點的中心 */
export function candidates(days: Spot[][]): Stay[] {
  const all = days.flat();
  const list = HUBS.filter((h) => all.some((s) => distanceKm(h, s) < 25));
  days.forEach((d) => {
    if (!d.length) return;
    const c = { lat: d.reduce((t, s) => t + s.lat, 0) / d.length, lng: d.reduce((t, s) => t + s.lng, 0) / d.length };
    if (HUBS.some((h) => distanceKm(h, c) < 12)) return;
    if (list.some((h) => h.dynamic && distanceKm(h, c) < 5)) return;
    const counts = new Map<string, number>();
    for (const s of d) counts.set(s.area, (counts.get(s.area) ?? 0) + 1);
    const area = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const city = d.find((s) => s.area === area)!.city;
    list.push({ id: `near-${c.lat.toFixed(3)}-${c.lng.toFixed(3)}`, name: `${area}附近`, search: `${city}${area}`, lat: c.lat, lng: c.lng, dynamic: true });
  });
  return list;
}

/**
 * 第 n 晚住在 s 的通勤分鐘數：第 n 天最後一站回住宿 + 第 n+1 天從住宿到第一站。
 * 第一晚加上「機場 → 住宿放行李 → 第一天第一站」；回程日沒有景點就直接從住宿去機場。
 */
export function nightCost(s: Stay, n: number, days: Spot[][], ap: Airports) {
  const nights = days.length - 1;
  const today = days[n] ?? [];
  const next = days[n + 1] ?? [];
  let t = 0;
  if (today.length) t += travel(today[today.length - 1], s);
  if (next.length) t += travel(s, next[0]);
  if (n === 0) {
    t += airportLeg(s, ap.arr);
    if (today.length) t += travel(s, today[0]);
  }
  if (n === nights - 1 && !next.length) t += airportLeg(s, ap.dep);
  return t;
}

export interface Suggestion {
  /** 每晚住哪 */
  nights: Stay[];
  /** 每晚通勤分鐘 */
  perNight: number[];
  /** 總通勤分鐘（不含換飯店的成本） */
  travel: number;
  switches: number;
}

function summarize(nights: Stay[], days: Spot[][], ap: Airports): Suggestion {
  const perNight = nights.map((s, n) => nightCost(s, n, days, ap));
  return { nights, perNight, travel: perNight.reduce((a, b) => a + b, 0), switches: nights.filter((s, n) => n > 0 && s.id !== nights[n - 1].id).length };
}

export interface LodgingAdvice {
  airports: Airports;
  /** 全程住同一區，最好的前幾名 */
  single: Suggestion[];
  /** 換飯店比較省的話，最好的換法 */
  split: Suggestion | null;
  candidates: Stay[];
}

export function advise(days: Spot[][], ap: Airports): LodgingAdvice | null {
  const nights = days.length - 1;
  const cands = candidates(days);
  if (nights < 1 || !cands.length) return null;

  const single = cands
    .map((c) => summarize(Array(nights).fill(c), days, ap))
    .sort((a, b) => a.travel - b.travel)
    .slice(0, 4);

  // 動態規劃：每晚住哪裡，換飯店要多付 SWITCH_MIN
  const cost = cands.map((c) => Array.from({ length: nights }, (_, n) => nightCost(c, n, days, ap)));
  let best = cands.map((_, i) => ({ total: cost[i][0], path: [i] }));
  for (let n = 1; n < nights; n++) {
    best = cands.map((_, i) => {
      const from = best.reduce((a, b, j) => {
        const v = b.total + (j === i ? 0 : SWITCH_MIN);
        return v < a.v ? { v, j } : a;
      }, { v: Infinity, j: 0 });
      return { total: from.v + cost[i][n], path: [...best[from.j].path, i] };
    });
  }
  const top = best.reduce((a, b) => (b.total < a.total ? b : a));
  const split = summarize(top.path.map((i) => cands[i]), days, ap);
  // 省下的通勤時間要超過換飯店的成本才推薦
  const worth = split.switches > 0 && single[0].travel - split.travel > split.switches * SWITCH_MIN;
  return { airports: ap, single, split: worth ? split : null, candidates: cands };
}

/** 連續住同一個地方的幾晚合成一段，例如「第 1~2 晚住難波」 */
export function segments(nights: (Stay | null)[]) {
  const out: { stay: Stay | null; from: number; to: number }[] = [];
  nights.forEach((s, n) => {
    const last = out[out.length - 1];
    if (last && last.stay?.id === s?.id) last.to = n;
    else out.push({ stay: s, from: n, to: n });
  });
  return out;
}
