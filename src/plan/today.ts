import type { Spot, Trip } from '../types';
import { computeDay, type Item } from './schedule';
import { PACE, legBetween, type DayInfo } from './time';
import type { Leg, Mode } from './transport';

/** 旅途中每一站的進度（時間用「當天第幾分鐘」） */
export interface Visit {
  arrived?: number;
  left?: number;
  skipped?: boolean;
}

export const visitKey = (day: number, id: string) => `${day}:${id}`;

/** 今天是旅行的第幾天（從 0 算）；沒有出發日期、或今天不在旅行期間就回傳 null */
export function tripDayIndex(trip: Trip, now = new Date()): number | null {
  if (!trip.startDate) return null;
  const start = new Date(`${trip.startDate}T00:00:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d = Math.round((today.getTime() - start.getTime()) / 86400000);
  return d >= 0 && d < trip.days ? d : null;
}

export const minuteOfDay = (d = new Date()) => d.getHours() * 60 + d.getMinutes();

export type SpotItem = Extract<Item, { kind: 'spot' }>;

export interface TodayState {
  /** 已經去過或跳過的 */
  done: Spot[];
  /** 現在在這裡 */
  here: { spot: Spot; arrived: number; until: number; due: number } | null;
  /** 下一站：怎麼去、幾點到 */
  next: { item: SpotItem; fromHotel: boolean } | null;
  /** 之後的行程（含用餐） */
  later: Item[];
  /** 今天大約幾點結束 */
  finish: number;
  overtime: number;
  /** 比原本預定晚幾分鐘（負數 = 提早） */
  late: number;
  /** 時間不夠時可以考慮跳過的可去景點 */
  skippable: Spot[];
}

/**
 * 依「現在幾點」和每一站的進度，重新算今天接下來的時間。
 * now：實際的現在時間（旅途中）或模擬的時間（預覽）。
 * hotel：今天從哪裡出發（沒住宿資料就是 null）。
 */
export function todayState(
  stops: Spot[],
  visits: Record<string, Visit>,
  day: number,
  info: DayInfo,
  trip: Trip,
  now: number,
  legModes: Record<string, Mode> | undefined,
  hotel: { lat: number; lng: number } | null,
): TodayState {
  const v = (s: Spot) => visits[visitKey(day, s.id)] ?? {};
  const done = stops.filter((s) => v(s).left !== undefined || v(s).skipped);
  const remaining = stops.filter((s) => !done.includes(s));
  const mult = PACE[trip.pace].stay;
  const planned = computeDay(stops, info, trip, legModes);
  const plannedAt = new Map(planned.items.flatMap((it) => (it.kind === 'spot' ? [[it.spot.id, it.arrive] as const] : [])));
  const run = (list: Spot[], start: number) => computeDay(list, { ...info, start: Math.max(0, start) }, trip, legModes, start);

  const hereSpot = remaining.find((s) => v(s).arrived !== undefined) ?? null;
  let items: Item[];
  let finish: number;
  let overtime: number;
  let here: TodayState['here'] = null;
  let fromHotel = false;

  if (hereSpot) {
    // 在景點裡：待超過預定時間的話，後面整個往後推
    const arrived = v(hereSpot).arrived!;
    const stay = hereSpot.stayMinutes * mult;
    const list = [hereSpot, ...remaining.filter((s) => s !== hereSpot)];
    const r = run(list, Math.max(arrived, now - stay));
    const first = r.items.find((it): it is SpotItem => it.kind === 'spot')!;
    here = { spot: hereSpot, arrived, until: Math.max(first.leave, now), due: Math.round(arrived + stay) };
    items = r.items.slice(r.items.indexOf(first) + 1);
    [finish, overtime] = [r.finish, r.overtime];
  } else {
    const last = [...done].reverse().find((s) => v(s).left !== undefined);
    if (last) {
      // 從上一站出發：用停留 0 分鐘的上一站當起點，算出到下一站的交通
      const r = run([{ ...last, stayMinutes: 0 }, ...remaining], Math.max(now, v(last).left!));
      items = r.items.slice(r.items.findIndex((it) => it.kind === 'spot') + 1);
      [finish, overtime] = [r.finish, r.overtime];
    } else {
      // 還沒出門：一天的開始時間 = 到第一站的時間（跟行程頁一樣）；來不及的話就從現在出發、加上從飯店過去的時間
      fromHotel = true;
      const go = remaining[0] && hotel ? legBetween(hotel, remaining[0]).minutes : 20;
      const r = run(remaining, Math.max(info.start, now + go));
      items = r.items;
      [finish, overtime] = [r.finish, r.overtime];
    }
  }

  const nextIdx = items.findIndex((it) => it.kind === 'spot');
  const next = nextIdx >= 0 ? { item: items[nextIdx] as SpotItem, fromHotel } : null;
  const later = nextIdx >= 0 ? items.slice(nextIdx + 1) : items;
  const ref = here ? { id: here.spot.id, at: here.arrived } : next ? { id: next.item.spot.id, at: next.item.arrive } : null;
  const late = ref && plannedAt.has(ref.id) ? Math.round(ref.at - plannedAt.get(ref.id)!) : 0;
  const skippable = overtime > 15 ? remaining.filter((s) => s.status === 'maybe' && s !== hereSpot) : [];
  return { done, here, next, later, finish, overtime, late, skippable };
}

export type { Leg };
