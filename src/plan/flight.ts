import type { Flight, Spot, Trip } from '../types';
import { AIRPORTS, type Airport } from './hubs';
import { nearestAirport } from './lodging';
import { fmt, hm } from './time';

/** 目的地：預設機場只是建議，訂機票時可以改 */
export const REGIONS: { id: string; label: string; sub: string; airport: string }[] = [
  { id: '關西', label: '關西', sub: '京都・大阪・奈良', airport: 'KIX' },
  { id: '東京', label: '東京', sub: '東京・橫濱・鎌倉', airport: 'NRT' },
  { id: '北海道', label: '北海道', sub: '札幌・小樽・函館', airport: 'CTS' },
  { id: '九州', label: '九州', sub: '福岡・由布院・熊本', airport: 'FUK' },
  { id: '沖繩', label: '沖繩', sub: '那霸・北谷・美麗海', airport: 'OKA' },
  { id: '其他', label: '其他', sub: '名古屋、北陸、東北…', airport: '' },
];

/** 落地後：入境、領行李約 60 分，到市區，再 20 分放行李 */
const IMMIGRATION = 60;
const DROP_BAGS = 20;
/** 國際線建議提早 2 小時到機場 */
const CHECK_IN = 120;

export const airportByCode = (code?: string) => AIRPORTS.find((a) => a.code === code);

const clamp = (m: number) => Math.min(23 * 60 + 45, Math.max(0, m));
const up15 = (m: number) => Math.ceil(m / 15) * 15;
const down15 = (m: number) => Math.floor(m / 15) * 15;

/** 降落時間 → 第一天大約幾點能開始玩 */
export function startAfterLanding(land: string, ap?: Airport) {
  return fmt(clamp(up15(hm(land) + IMMIGRATION + (ap?.toCity ?? 60) + DROP_BAGS)));
}

/** 起飛時間 → 最後一天幾點前要出發去機場 */
export function leaveBeforeTakeoff(takeoff: string, ap?: Airport) {
  return fmt(clamp(down15(hm(takeoff) - CHECK_IN - (ap?.toCity ?? 60))));
}

/** 填了機票時間，就換算第一天開始、最後一天結束的時間 */
export function timesFromFlight(f: Flight | undefined): Partial<Pick<Trip, 'arriveTime' | 'leaveTime'>> {
  if (!f) return {};
  const out: Partial<Pick<Trip, 'arriveTime' | 'leaveTime'>> = {};
  if (f.land) out.arriveTime = pad(startAfterLanding(f.land, airportByCode(f.in)));
  if (f.takeoff) out.leaveTime = pad(leaveBeforeTakeoff(f.takeoff, airportByCode(f.out)));
  return out;
}
const pad = (t: string) => t.padStart(5, '0');

export const hasFlight = (t: Trip) => !!(t.flight?.land || t.flight?.takeoff || t.flight?.in || t.flight?.out);

/** 進、出的機場：機票 → 想從哪進出 → 依景點最近的國際機場 */
export function tripAirports(t: Trip, spots: Pick<Spot, 'lat' | 'lng'>[]): { arr: Airport; dep: Airport; auto: boolean } {
  const fallback = airportByCode(t.airport) ?? nearestAirport(spots);
  const arr = airportByCode(t.flight?.in) ?? fallback;
  const dep = airportByCode(t.flight?.out) ?? fallback;
  return { arr, dep, auto: !t.flight?.in && !t.flight?.out && !t.airport };
}

/** 依目的地和天數自動命名，例如「關西 5 天」 */
export function autoName(t: Pick<Trip, 'region' | 'days' | 'daysTbd'>) {
  const where = t.region && t.region !== '其他' ? t.region : '日本';
  return t.daysTbd ? `${where}旅行` : `${where} ${t.days} 天`;
}
