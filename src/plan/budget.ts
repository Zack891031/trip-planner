import type { BudgetPrefs, FoodLevel, HotelLevel, Spot, Trip } from '../types';
import type { Airport, Stay } from './hubs';
import { fareParts, type FarePart } from './rail';
import { computeDay } from './schedule';
import { distanceKm } from '../geo';
import { DEFAULT_TRANSPORT, transitOption, type Mode } from './transport';
import type { DayInfo } from './time';

/**
 * 預算估算（每人）。都是大概的行情，不是即時價格：
 * - 住宿：依等級、住宿區、季節（櫻花、紅葉、連假）、週末估一間房一晚，再依人數分攤
 * - 交通：每天景點之間（含計程車、租車分攤）＋住宿到第一站、最後一站回住宿＋機場來回；
 *   某天搭地鐵的錢超過一日券就改用一日券算
 * - 門票：景點介紹裡的價格（自己填的優先）；餐廳、市場算在餐費裡
 * - 餐費：依等級估一天，抵達日、回程日只算吃得到的那幾餐
 * - 機票、購物：自己填（台幣）
 */

export const DEFAULT_BUDGET: BudgetPrefs = { hotel: 'mid', food: 'mid' };

export const HOTEL_LABEL: Record<HotelLevel, string> = { budget: '平價', mid: '舒適', high: '高級' };
export const HOTEL_HINT: Record<HotelLevel, string> = { budget: '商務旅館、青旅', mid: '一般飯店', high: '高級飯店、溫泉旅館' };
/** 一間雙人房一晚（日圓，淡季平日、一般住宿區） */
const ROOM: Record<HotelLevel, number> = { budget: 9000, mid: 17000, high: 40000 };
/** 住宿區的房價高低 */
const AREA: Record<string, number> = {
  gion: 1.3, arashiyama: 1.3, 'kyoto-st': 1.15, kawaramachi: 1.15,
  umeda: 1.1, namba: 1, tennoji: 0.9, usj: 1.25, 'shin-osaka': 0.9, nara: 0.95, sannomiya: 0.9,
  shinjuku: 1.2, shibuya: 1.25, ikebukuro: 0.95, ueno: 1, 'tokyo-st': 1.2, ginza: 1.25, asakusa: 1, shinagawa: 1.05,
  maihama: 1.5, yokohama: 1, hakone: 1.6, kawaguchiko: 1.4,
  hakata: 0.85, tenjin: 0.9, 'sapporo-st': 0.9,
};

export const FOOD_LABEL: Record<FoodLevel, string> = { save: '省錢', mid: '一般', rich: '享受' };
export const FOOD_HINT: Record<FoodLevel, string> = { save: '超商、拉麵、牛丼', mid: '定食、燒肉午餐', rich: '壽司、割烹、和牛' };
/** 每人一天三餐＋點心（日圓） */
const FOOD: Record<FoodLevel, number> = { save: 3500, mid: 6000, rich: 12000 };
const MEAL_SHARE = { breakfast: 0.15, lunch: 0.35, dinner: 0.5 };

/** 機場到市區單程（日圓，每人；一般的電車或巴士） */
const AIRPORT_YEN: Record<string, number> = {
  KIX: 1300, ITM: 650, NRT: 1500, HND: 500, FUK: 260, CTS: 1150, NGO: 1300, OKA: 300, HIJ: 1450, KMQ: 1300, SDJ: 680,
};

/** 一日券（參考價格，出發前到官網確認） */
interface Pass {
  name: string;
  yen: (weekend: boolean) => number;
  covers: (p: FarePart, at: { lat: number; lng: number }) => boolean;
}
const inBox = (p: { lat: number; lng: number }, s: number, n: number, w: number, e: number) => p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e;
const PASSES: Pass[] = [
  {
    name: '京都地下鐵・巴士一日券',
    yen: () => 1100,
    covers: (p, at) => p.op === 195 || (!!p.bus && inBox(at, 34.9, 35.08, 135.66, 135.82)),
  },
  {
    name: '大阪地鐵一日券（エンジョイエコカード）',
    yen: (weekend) => (weekend ? 620 : 820),
    covers: (p, at) => p.op === 249 || (!!p.bus && inBox(at, 34.58, 34.76, 135.4, 135.6)),
  },
  {
    name: 'Tokyo Subway Ticket（24 小時）',
    yen: () => 800,
    covers: (p) => p.op === 18 || (p.op === 119 && p.cat === 3),
  },
];

/** 季節：櫻花、黃金週、暑假、盂蘭盆、紅葉、過年房價會漲 */
function season(d: Date): { mult: number; label: string | null } {
  const md = (d.getMonth() + 1) * 100 + d.getDate();
  if (md >= 1228 || md <= 103) return { mult: 1.5, label: '過年' };
  if (md >= 325 && md <= 410) return { mult: 1.4, label: '櫻花季' };
  if (md >= 427 && md <= 506) return { mult: 1.4, label: '黃金週' };
  if (md >= 810 && md <= 816) return { mult: 1.4, label: '盂蘭盆節' };
  if (md >= 720 && md <= 831) return { mult: 1.2, label: '暑假' };
  if (md >= 1110 && md <= 1205) return { mult: 1.3, label: '紅葉季' };
  return { mult: 1, label: null };
}

/** 從「成人約 ¥500」「一日券約 ¥8,600 起」找出價格；免費回傳 0，看不出來回傳 null */
export function parseTicket(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.match(/[¥￥]\s*([\d,]+)|([\d,]+)\s*(?:円|日圓|日元)/);
  if (m) return Number((m[1] ?? m[2]).replace(/,/g, ''));
  // 「公園免費，天守閣要門票」這種：有要付費的部分，價格不明
  if (/免費|無料|free/i.test(text) && !/要門票|需門票|要買票|付費|收費|要錢/.test(text)) return 0;
  return null;
}

/** 餐廳、市場、購物不算門票（餐費、購物另外算） */
const noTicket = (s: Spot) => s.category === '美食' || s.category === '咖啡甜點' || s.category === '購物';

export interface BudgetNight {
  night: number;
  date: Date | null;
  stay: Stay | null;
  /** 不是自己選的，是依建議的住宿區估的 */
  suggested: boolean;
  room: number;
  perPerson: number;
  tags: string[];
}
export interface BudgetDayTransport {
  day: number;
  spots: number;
  hotel: number;
  airport: number;
  pass: { name: string; yen: number; spend: number } | null;
  total: number;
}
export interface BudgetTicket {
  spot: Spot;
  day: number;
  yen: number | null;
  mine: boolean;
}
export interface BudgetDayFood {
  day: number;
  meals: string;
  yen: number;
}
export interface Budget {
  people: number;
  rooms: number;
  nights: BudgetNight[];
  transport: BudgetDayTransport[];
  airports: { arr: Airport; dep: Airport; yen: number };
  tickets: BudgetTicket[];
  food: BudgetDayFood[];
  /** 每人日圓小計 */
  yen: { hotel: number; transport: number; ticket: number; food: number };
}

const round100 = (n: number) => Math.round(n / 100) * 100;

export function estimateBudget(opts: {
  days: Spot[][];
  infos: DayInfo[];
  trip: Trip;
  stays: (Stay | null)[];
  suggested: Stay[] | null;
  airports: { arr: Airport; dep: Airport };
  legModes?: Record<string, Mode>;
}): Budget {
  const { days, infos, trip, stays, suggested, airports } = opts;
  const prefs = trip.budget ?? DEFAULT_BUDGET;
  const people = Math.max(1, (trip.transport ?? DEFAULT_TRANSPORT).people);
  const rooms = Math.ceil(people / 2);
  const last = days.length - 1;

  // 住宿
  const nights: BudgetNight[] = Array.from({ length: Math.max(0, last) }, (_, n) => {
    const mine = stays[n] ?? null;
    const stay = mine ?? suggested?.[n] ?? null;
    const date = infos[n]?.date ?? null;
    const tags: string[] = [];
    let mult = AREA[stay?.id ?? ''] ?? 1;
    if (date) {
      const s = season(date);
      if (s.label) tags.push(s.label);
      mult *= s.mult;
      // 週五、週六晚上
      if (date.getDay() === 5 || date.getDay() === 6) {
        tags.push('週末');
        mult *= 1.15;
      }
    }
    const room = round100(ROOM[prefs.hotel] * mult);
    return { night: n, date, stay, suggested: !mine && !!stay, room, perPerson: round100((room * rooms) / people), tags };
  });

  // 交通
  const ap = (a: Airport) => AIRPORT_YEN[a.code] ?? 1000;
  const fareTo = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => (distanceKm(a, b) <= 1.1 ? 0 : transitOption(a, b).yen);
  const transport: BudgetDayTransport[] = days.map((spots, i) => {
    const r = computeDay(spots, infos[i], trip, opts.legModes);
    const from = i > 0 ? (nights[i - 1]?.stay ?? null) : null;
    const to = i < last ? (nights[i]?.stay ?? null) : null;
    let hotel = 0;
    if (spots.length && from) hotel += fareTo(from, spots[0]);
    if (spots.length && to) hotel += fareTo(spots[spots.length - 1], to);
    const airport = (i === 0 ? ap(airports.arr) : 0) + (i === last ? ap(airports.dep) : 0);

    // 這天搭地鐵、公車的錢夠不夠買一日券
    const weekend = !!infos[i]?.date && [0, 6].includes(infos[i].date!.getDay());
    let pass: BudgetDayTransport['pass'] = null;
    let prev: Spot | null = null;
    const parts: { p: FarePart; at: { lat: number; lng: number } }[] = [];
    for (const it of r.items) {
      if (it.kind !== 'spot') continue;
      if (prev && it.leg?.mode === 'transit' && it.leg.steps) {
        const at = { lat: (prev.lat + it.spot.lat) / 2, lng: (prev.lng + it.spot.lng) / 2 };
        for (const p of fareParts(it.leg.steps)) parts.push({ p, at });
      }
      prev = it.spot;
    }
    for (const ps of PASSES) {
      const spend = parts.filter(({ p, at }) => ps.covers(p, at)).reduce((s, { p }) => s + p.yen, 0);
      const yen = ps.yen(weekend);
      if (spend > yen + 50 && (!pass || spend - yen > pass.spend - pass.yen)) pass = { name: ps.name, yen, spend };
    }
    const spotsYen = r.yen - (pass ? pass.spend - pass.yen : 0);
    return { day: i, spots: spotsYen, hotel, airport, pass, total: spotsYen + hotel + airport };
  });

  // 門票
  const tickets: BudgetTicket[] = days.flatMap((spots, day) =>
    spots
      .filter((s) => !noTicket(s))
      .map((spot) => {
        const mine = spot.ticketYen !== undefined && spot.ticketYen !== null;
        return { spot, day, yen: mine ? spot.ticketYen! : parseTicket(spot.ticket), mine };
      }),
  );

  // 餐費
  const food: BudgetDayFood[] = days.map((_, i) => {
    const info = infos[i];
    const meals: (keyof typeof MEAL_SHARE)[] = [];
    if (i > 0) meals.push('breakfast');
    if (info.start <= 13 * 60 && info.end >= 12 * 60) meals.push('lunch');
    if (i < last || info.end >= 19 * 60) meals.push('dinner');
    const share = meals.reduce((s, m) => s + MEAL_SHARE[m], 0);
    const name = { breakfast: '早', lunch: '午', dinner: '晚' };
    return { day: i, meals: meals.length ? `${meals.map((m) => name[m]).join('、')}餐` : '不在日本吃', yen: round100(FOOD[prefs.food] * share) };
  });

  const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
  return {
    people,
    rooms,
    nights,
    transport,
    airports: { ...airports, yen: ap(airports.arr) + ap(airports.dep) },
    tickets,
    food,
    yen: {
      hotel: sum(nights, (n) => n.perPerson),
      transport: round100(sum(transport, (t) => t.total)),
      ticket: sum(tickets, (t) => t.yen ?? 0),
      food: sum(food, (f) => f.yen),
    },
  };
}
