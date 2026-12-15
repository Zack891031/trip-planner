import { distanceKm } from '../geo';
import { railReady, railRoute, type RailStep } from './rail';

export type Mode = 'walk' | 'transit' | 'taxi' | 'car';
export const MODE_LABEL: Record<Mode, string> = { walk: '走路', transit: '電車・巴士', taxi: '計程車', car: '自駕' };

export type Priority = 'save' | 'balance' | 'fast';
export const PRIORITY_LABEL: Record<Priority, string> = { save: '省錢', balance: '平衡', fast: '省時' };

export interface Transport {
  /** 可以搭計程車 */
  taxi: boolean;
  /** 可以租車自駕 */
  car: boolean;
  priority: Priority;
  /** 同行人數：計程車、租車的費用大家分 */
  people: number;
}
export const DEFAULT_TRANSPORT: Transport = { taxi: true, car: false, priority: 'balance', people: 2 };

/** 一分鐘值多少日圓：用來比較「花錢省時間」划不划算 */
const YEN_PER_MIN: Record<Priority, number> = { save: 12, balance: 35, fast: 90 };
/** 租車一天（小型車＋保險）與還車的時間 */
export const CAR_DAY_YEN = 8000;

export interface LegOption {
  mode: Mode;
  minutes: number;
  /** 費用（日圓）：電車是每人，計程車、自駕是每台 */
  yen: number;
  /** 計程車費用範圍 */
  yenHigh?: number;
  /** 這段要走的公里數（搭車也要走到車站、停車場） */
  walkKm: number;
  /** 搭電車：走到哪一站、搭哪條線、在哪轉車 */
  steps?: RailStep[];
}

export interface Leg extends LegOption {
  /** 自動建議的交通方式 */
  recommended: Mode;
  /** 是使用者自己選的 */
  manual: boolean;
  options: LegOption[];
}

const round = (n: number, step: number) => Math.round(n / step) * step;

/** 搭電車・巴士的分鐘數（含走到車站、等車、轉乘） */
export function transitMinutes(km: number) {
  const ride = km <= 10 ? (km / 20) * 60 : 30 + ((km - 10) / 80) * 60;
  return round(15 + ride * 1.05 + (km > 3 ? 5 : 0), 5);
}

/** 直達公車：走到站牌、等車約 12 分，市區時速約 15 公里（12 公里以上就不考慮） */
const busMinutes = (km: number) => (km <= 12 ? 12 + ((km * 1.3) / 15) * 60 : Infinity);

/**
 * 搭大眾運輸：鐵路網載入後用實際路線（搭哪條線、在哪轉車），比直達公車慢就改搭公車；
 * 鐵路網還沒載入、或附近沒有車站，就用直線距離估算。
 */
export function transitOption(a: { lat: number; lng: number }, b: { lat: number; lng: number }): LegOption {
  const d = distanceKm(a, b);
  if (railReady()) {
    const rail = railRoute(a, b);
    const bus = busMinutes(d);
    if (rail && rail.minutes <= bus) return { mode: 'transit', minutes: rail.minutes, yen: rail.yen, walkKm: rail.walkKm, steps: rail.steps };
    if (Number.isFinite(bus)) {
      const minutes = Math.round(bus);
      return { mode: 'transit', minutes, yen: 230, walkKm: 0.4, steps: [{ t: 'bus', minutes, km: d }] };
    }
  }
  return { mode: 'transit', minutes: transitMinutes(d), yen: d <= 3 ? 200 : round(170 + d * 14, 10), walkKm: 0.8 };
}

/**
 * 估算各種交通方式（電車見 transitOption；其他用直線距離）：
 * - 走路：實際路線約直線的 1.35 倍，時速 4.5 公里
 * - 電車・巴士：走到車站、等車約 15 分；市區（含轉乘、巴士）平均時速約 20 公里，跨城市約 80 公里
 * - 計程車：叫車 5 分；市區時速約 18 公里，郊區 25，長距離走高速約 45
 *   車資照日本常見的跳錶：起跳 ¥500（1.1 公里），之後每 260 公尺 ¥100，塞車的時間另加約 5%
 * - 自駕：跟計程車一樣快，另外抓 10 分找停車位；油錢每公里約 ¥15，市區停車一次約 ¥600
 */
export function legOptions(a: { lat: number; lng: number }, b: { lat: number; lng: number }): LegOption[] {
  const d = distanceKm(a, b);
  const road = d * 1.25;
  const out: LegOption[] = [];
  if (d <= 3) out.push({ mode: 'walk', minutes: Math.max(3, Math.round(((d * 1.35) / 4.5) * 60)), yen: 0, walkKm: d * 1.35 });
  if (d > 0.6) {
    out.push(transitOption(a, b));
  }
  if (d > 0.6 && d <= 60) {
    const speed = road <= 5 ? 18 : road <= 20 ? 25 : 45;
    const drive = (road / speed) * 60;
    const fare = (500 + Math.ceil(Math.max(0, road - 1.1) / 0.26) * 100) * 1.05;
    out.push({ mode: 'taxi', minutes: round(5 + drive, 5), yen: round(fare * 0.9, 100), yenHigh: round(fare * 1.15, 100), walkKm: 0.05 });
    out.push({ mode: 'car', minutes: round(10 + drive, 5), yen: round(road * 15 + 600, 100), walkKm: 0.3 });
  }
  return out;
}

/** 這段路的「代價」：時間換算成日圓 + 每人分攤的費用 + 走太久的疲勞 */
export function legScore(o: LegOption, t: Transport) {
  const perPerson = o.mode === 'transit' ? o.yen : o.yen / Math.max(1, t.people);
  const walkMin = o.mode === 'walk' ? o.minutes : 0;
  const tired = Math.max(0, walkMin - 15) * YEN_PER_MIN[t.priority] * 0.6;
  return o.minutes * YEN_PER_MIN[t.priority] + perPerson + tired;
}

const allowed = (m: Mode, t: Transport, carDay: boolean) =>
  m === 'walk' || m === 'transit' || (m === 'taxi' && t.taxi) || (m === 'car' && carDay);

function pick(opts: LegOption[], t: Transport, carDay: boolean): LegOption {
  const ok = opts.filter((o) => allowed(o.mode, t, carDay) && !(carDay && o.mode === 'taxi'));
  // 自駕日：除了很近的走路，其他都開車（車要一路開著走）
  if (carDay) {
    const car = ok.find((o) => o.mode === 'car');
    const walk = ok.find((o) => o.mode === 'walk');
    if (walk && walk.minutes <= 12) return walk;
    if (car) return car;
  }
  return (ok.length ? ok : opts).reduce((x, y) => (legScore(y, t) < legScore(x, t) ? y : x));
}

export const legKey = (a: { id: string }, b: { id: string }) => `${a.id}>${b.id}`;

/**
 * 決定一天裡每段路怎麼走。可以租車的話，比較「整天自駕」和「不開車」哪個划算
 * （自駕要加上一天的租車費）。使用者手動選的交通方式優先。
 */
export function planLegs(
  spots: { id: string; lat: number; lng: number }[],
  t: Transport,
  manual: Record<string, Mode> = {},
): { legs: (Leg | null)[]; carDay: boolean } {
  // 只列出使用者允許的交通方式（手動選過的保留）
  const opts = spots.map((s, i) => {
    if (i === 0) return null;
    const want = manual[legKey(spots[i - 1], s)];
    return legOptions(spots[i - 1], s).filter((o) => o.mode === want || o.mode === 'walk' || o.mode === 'transit' || (o.mode === 'taxi' && t.taxi) || (o.mode === 'car' && t.car));
  });
  const build = (carDay: boolean) =>
    opts.map((o, i): Leg | null => {
      if (!o) return null;
      const rec = pick(o, t, carDay);
      const want = manual[legKey(spots[i - 1], spots[i])];
      const chosen = (want && o.find((x) => x.mode === want)) || rec;
      return { ...chosen, recommended: rec.mode, manual: !!want && chosen.mode === want, options: o };
    });
  const score = (legs: (Leg | null)[]) => legs.reduce((s, l) => s + (l ? legScore(l, t) : 0), 0);
  const plain = build(false);
  if (!t.car) return { legs: plain, carDay: false };
  const driving = build(true);
  const rental = CAR_DAY_YEN / Math.max(1, t.people);
  return score(driving) + rental < score(plain) ? { legs: driving, carDay: true } : { legs: plain, carDay: false };
}

/** 每人的交通費：電車每人一張票，計程車、自駕平分 */
export function perPersonYen(legs: (Leg | null)[], carDay: boolean, t: Transport) {
  const people = Math.max(1, t.people);
  const sum = legs.reduce((s, l) => (l ? s + (l.mode === 'transit' ? l.yen : l.yen / people) : s), 0);
  return Math.round(sum + (carDay ? CAR_DAY_YEN / people : 0));
}

export const yen = (n: number) => `¥${Math.round(n).toLocaleString('en-US')}`;
