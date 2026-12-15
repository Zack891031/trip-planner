import type { Spot, Trip } from '../types';
import { PACE, dayInfos, hm, type DayInfo } from './time';

/**
 * 粗估「這些景點要玩幾天」和「這趟有幾天能玩」，給分類時的容量條用。
 * 不用真的排一次行程（太慢），用停留時間加上交通的經驗值估算，單位是「完整的一天」。
 */

const MEAL: Record<Trip['pace'], number> = { relaxed: 75, normal: 60, packed: 45 };
/** 同一區的景點之間平均要走多久 */
const SAME_AREA = 12;
/** 換一個區域：搭車、找路，平均多久 */
const NEW_AREA = 30;
/** 排不滿：景點時間和交通很難剛好塞滿一天 */
const FILL: Record<Trip['pace'], number> = { relaxed: 0.85, normal: 0.92, packed: 0.95 };

function usable(info: DayInfo, pace: Trip['pace']) {
  let m = info.end - info.start;
  if (m <= 0) return 0;
  if (info.start <= hm('12:30') && info.end >= hm('13:00')) m -= MEAL[pace];
  if (info.start <= hm('18:30') && info.end >= hm('19:00')) m -= MEAL[pace] + 15;
  return Math.max(0, m);
}

/** 完整一天能用來逛景點的分鐘數 */
function fullDay(trip: Trip) {
  const p = PACE[trip.pace];
  return usable({ index: 1, date: null, start: hm(p.start), end: hm(p.end) }, trip.pace) * FILL[trip.pace];
}

/** 這些景點大約要幾天 */
export function daysNeeded(spots: Spot[], trip: Trip) {
  if (!spots.length) return 0;
  const p = PACE[trip.pace];
  const areas = new Map<string, number>();
  for (const s of spots) areas.set(`${s.city}/${s.area}`, (areas.get(`${s.city}/${s.area}`) ?? 0) + 1);
  let min = spots.reduce((t, s) => t + s.stayMinutes * p.stay, 0);
  for (const n of areas.values()) min += NEW_AREA + (n - 1) * SAME_AREA;
  return min / fullDay(trip);
}

/** 這趟能玩幾天（抵達日、回程日只算能玩的那幾個小時） */
export function daysAvailable(trip: Trip) {
  const full = fullDay(trip) / FILL[trip.pace];
  return dayInfos(trip).reduce((t, d) => t + usable(d, trip.pace), 0) / full;
}

/** 要玩完 need 天的量，建議排幾天（含抵達日和回程日） */
export function suggestDays(need: number, trip: Trip) {
  for (let d = 1; d <= 21; d++) if (daysAvailable({ ...trip, days: d }) >= need) return d;
  return 21;
}

export interface Capacity {
  must: number;
  maybe: number;
  available: number;
  /** 必去放不下 */
  over: boolean;
  /** 必去加可去全部放得下 */
  allFit: boolean;
  suggest: number;
}

export function capacity(spots: Spot[], trip: Trip): Capacity {
  const must = daysNeeded(spots.filter((s) => s.status === 'must'), trip);
  const both = daysNeeded(spots.filter((s) => s.status === 'must' || s.status === 'maybe'), trip);
  const available = daysAvailable(trip);
  return { must, maybe: Math.max(0, both - must), available, over: must > available + 0.05, allFit: both <= available + 0.05, suggest: suggestDays(must, trip) };
}

/** 0.5 天為單位：「約 2.5 天」 */
export const halfDays = (d: number) => {
  const r = Math.round(d * 2) / 2;
  return r < 0.5 && d > 0 ? '不到半' : String(r);
};
