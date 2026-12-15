import type { Pace, Spot, Trip } from '../types';
import { distanceKm } from '../geo';
import { transitOption } from './transport';

/** 時間都用「當天第幾分鐘」表示，例如 9:30 = 570 */
export const hm = (s: string) => {
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 9 * 60;
};
export const fmt = (min: number) => {
  const m = Math.round(min);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};
export const dur = (min: number) => {
  const m = Math.round(min / 5) * 5;
  if (m < 60) return `${m} 分`;
  return m % 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m / 60} 小時`;
};

export const PACE = {
  relaxed: { start: '09:30', end: '18:30', stay: 1.15, label: '悠閒' },
  normal: { start: '09:00', end: '20:00', stay: 1, label: '標準' },
  packed: { start: '08:00', end: '21:30', stay: 0.85, label: '特種兵' },
} satisfies Record<Pace, { start: string; end: string; stay: number; label: string }>;

export interface DayInfo {
  index: number;
  date: Date | null;
  start: number;
  end: number;
}

const WEEK = '日一二三四五六';
export const weekdayZh = (d: Date) => WEEK[d.getDay()];
export const dateLabel = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}（${weekdayZh(d)}）`;

/** 每天可以玩的時段：第一天從落地後開始，最後一天到出發去機場為止 */
export function dayInfos(trip: Trip): DayInfo[] {
  const p = PACE[trip.pace];
  const base = trip.startDate ? new Date(`${trip.startDate}T00:00:00`) : null;
  return Array.from({ length: trip.days }, (_, i) => {
    let start = hm(p.start);
    let end = hm(p.end);
    if (i === 0) start = Math.max(start, hm(trip.arriveTime));
    if (i === trip.days - 1) end = Math.min(end, hm(trip.leaveTime));
    const date = base ? new Date(base.getFullYear(), base.getMonth(), base.getDate() + i) : null;
    return { index: i, date, start, end: Math.max(start, end) };
  });
}

export interface BasicLeg {
  mode: 'walk' | 'transit';
  minutes: number;
  /** 這段路要走的公里數（搭車也要走到車站） */
  walkKm: number;
}

/**
 * 用直線距離估算交通時間（還沒接 Google 路線 API）。
 * 1 公里內用走的；更遠搭電車（見 transport.ts 的 transitOption：有鐵路網就照實際路線算）。
 */
export function legBetween(a: Pick<Spot, 'lat' | 'lng'>, b: Pick<Spot, 'lat' | 'lng'>): BasicLeg {
  const d = distanceKm(a, b);
  if (d <= 1.1) {
    const km = d * 1.35;
    return { mode: 'walk', minutes: Math.max(3, Math.round((km / 4.5) * 60)), walkKm: km };
  }
  const t = transitOption(a, b);
  return { mode: 'transit', minutes: t.minutes, walkKm: t.walkKm };
}

/** 景點內大約要走多少公里 */
export function walkInside(s: Pick<Spot, 'category' | 'stayMinutes'>) {
  const base: Record<string, number> = { 寺社: 1.2, 自然: 2, 購物: 1.5, 景點: 1, 美食: 0.2, 咖啡甜點: 0.1, 夜景: 0.6, 其他: 0.8 };
  if (s.category === '體驗') return s.stayMinutes >= 300 ? 7 : 0.8;
  return base[s.category] ?? 0.8;
}

/** 從「週三公休」「月曜定休」之類的文字找出公休的星期幾（0 = 週日） */
export function closedWeekdays(text: string | null | undefined): { days: Set<number>; irregular: boolean } {
  const days = new Set<number>();
  if (!text) return { days, irregular: false };
  for (const m of text.matchAll(/(?:週|周|星期|每週|毎週)([一二三四五六日天])/g)) days.add(m[1] === '天' ? 0 : WEEK.indexOf(m[1]));
  for (const m of text.matchAll(/([日月火水木金土])曜/g)) days.add('日月火水木金土'.indexOf(m[1]));
  return { days, irregular: /不定休|不定期/.test(text) };
}

/** 「9:00-17:00」→ 開門、關門時間；跨午夜的關門時間加 24 小時 */
export function openingHours(text: string | null | undefined): { open: number; close: number } | null {
  const m = text?.match(/(\d{1,2})[:：](\d{2})\s*[-~〜～–—至到]\s*(\d{1,2})[:：](\d{2})/);
  if (!m) return null;
  const open = Number(m[1]) * 60 + Number(m[2]);
  let close = Number(m[3]) * 60 + Number(m[4]);
  if (close <= open) close += 24 * 60;
  return { open, close };
}

/** 從「建議時段」判斷適合早上還是晚上去 */
export function timePreference(text: string | null | undefined): 'morning' | 'evening' | null {
  if (!text) return null;
  if (/傍晚|晚上|夜|日落|黃昏|點燈/.test(text)) return 'evening';
  if (/清晨|早上|上午|早去|開門|一早/.test(text)) return 'morning';
  return null;
}
