import type { Pace, Spot } from '../types';
import { PACE, closedWeekdays, legBetween, openingHours, timePreference, walkInside, weekdayZh, type DayInfo, type Leg } from './time';

export type Note = { text: string; level: 'warn' | 'info' };

export type Item =
  | { kind: 'spot'; spot: Spot; arrive: number; leave: number; leg: Leg | null; notes: Note[]; meal?: 'lunch' | 'dinner' }
  | { kind: 'meal'; meal: 'lunch' | 'dinner'; at: number; minutes: number };

export type Fatigue = 'easy' | 'moderate' | 'tiring' | 'exhausting';
export const FATIGUE_LABEL: Record<Fatigue, string> = { easy: '輕鬆', moderate: '適中', tiring: '偏累', exhausting: '很累' };

export interface DayResult {
  items: Item[];
  finish: number;
  travelMin: number;
  walkKm: number;
  steps: number;
  transits: number;
  /** 0–100 */
  score: number;
  fatigue: Fatigue;
  overtime: number;
  /** 排序時用的懲罰分數：關門來不及、時段不合、超時 */
  penalty: number;
}

const LUNCH = 11 * 60 + 45;
const DINNER = 18 * 60;

/** 照順序走一遍這一天，算出每站的時間、注意事項與疲勞度 */
export function computeDay(spots: Spot[], info: DayInfo, pace: Pace): DayResult {
  const mult = PACE[pace].stay;
  const mealLen = pace === 'relaxed' ? 75 : pace === 'packed' ? 45 : 60;
  const items: Item[] = [];
  let t = info.start;
  let lunch = false;
  let dinner = false;
  let travelMin = 0;
  let walkKm = 0;
  let transits = 0;
  let penalty = 0;

  spots.forEach((s, i) => {
    const leg = i > 0 ? legBetween(spots[i - 1], s) : null;
    if (leg) {
      t += leg.minutes;
      travelMin += leg.minutes;
      walkKm += leg.walkKm;
      if (leg.mode === 'transit') transits++;
    }
    const isFood = s.category === '美食';
    let meal: 'lunch' | 'dinner' | undefined;
    for (const [flag, at, kind] of [
      [lunch, LUNCH, 'lunch'],
      [dinner, DINNER, 'dinner'],
    ] as const) {
      if (flag || t < at) continue;
      if (isFood && !meal) meal = kind;
      else {
        items.push({ kind: 'meal', meal: kind, at: t, minutes: mealLen + (kind === 'dinner' ? 15 : 0) });
        t += mealLen + (kind === 'dinner' ? 15 : 0);
      }
      if (kind === 'lunch') lunch = true;
      else dinner = true;
    }

    const notes: Note[] = [];
    const hours = openingHours(s.openHours);
    if (hours && t < hours.open) {
      const wait = hours.open - t;
      if (wait > 15) {
        notes.push({ text: `${Math.floor(hours.open / 60)}:${String(hours.open % 60).padStart(2, '0')} 才開門，要等 ${wait} 分`, level: 'info' });
        penalty += wait * 0.5;
      }
      t = hours.open;
    }
    const stay = Math.round((s.stayMinutes * mult) / 5) * 5;
    if (hours && t + Math.min(stay, 30) > hours.close) {
      notes.push({ text: `${Math.floor((hours.close % 1440) / 60)}:${String(hours.close % 60).padStart(2, '0')} 關門，可能來不及`, level: 'warn' });
      penalty += 300;
    }
    if (info.date) {
      const closed = closedWeekdays(s.closedDays);
      if (closed.days.has(info.date.getDay())) {
        notes.push({ text: `週${weekdayZh(info.date)}公休`, level: 'warn' });
        penalty += 400;
      }
      else if (closed.irregular) notes.push({ text: '不定休，出發前確認', level: 'info' });
    }
    const pref = timePreference(s.bestTime);
    if (pref === 'morning' && t > 11 * 60) {
      notes.push({ text: `建議早上去（${s.bestTime}）`, level: 'info' });
      penalty += 40;
    }
    if (pref === 'evening' && t + stay < 16 * 60 + 30) {
      notes.push({ text: `建議傍晚以後去（${s.bestTime}）`, level: 'info' });
      penalty += 40;
    }
    if (s.reservation) notes.push({ text: `要預約：${s.reservation}`, level: 'warn' });

    items.push({ kind: 'spot', spot: s, arrive: t, leave: t + stay, leg, notes, meal });
    t += stay;
    walkKm += walkInside(s);
  });

  const overtime = Math.max(0, t - info.end);
  penalty += overtime * 2;
  const active = spots.length ? t - info.start : 0;
  const score = Math.min(100, Math.round((active / 60) * 4 + walkKm * 4 + transits * 1.5));
  const fatigue: Fatigue = score < 45 ? 'easy' : score < 65 ? 'moderate' : score < 82 ? 'tiring' : 'exhausting';
  return {
    items,
    finish: t,
    travelMin,
    walkKm,
    steps: Math.round((walkKm * 1350) / 100) * 100,
    transits,
    score,
    fatigue,
    overtime,
    penalty,
  };
}

const cost = (order: Spot[], info: DayInfo, pace: Pace) => {
  const r = computeDay(order, info, pace);
  return r.travelMin + r.penalty;
};

/** 找出一天內最順的順序：從每個點出發各試一次「走最近的下一站」，再用搬移與反轉微調 */
export function orderDay(spots: Spot[], info: DayInfo, pace: Pace): Spot[] {
  if (spots.length < 2) return spots;
  let best = spots;
  let bestCost = cost(spots, info, pace);
  for (const first of spots) {
    const rest = spots.filter((s) => s !== first);
    const tour = [first];
    while (rest.length) {
      const cur = tour[tour.length - 1];
      let bi = 0;
      for (let i = 1; i < rest.length; i++) if (legBetween(cur, rest[i]).minutes < legBetween(cur, rest[bi]).minutes) bi = i;
      tour.push(rest.splice(bi, 1)[0]);
    }
    const c = cost(tour, info, pace);
    if (c < bestCost) [best, bestCost] = [tour, c];
  }
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    const n = best.length;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        // 把第 i 站移到第 j 個位置
        const moved = [...best];
        moved.splice(j, 0, moved.splice(i, 1)[0]);
        const c1 = cost(moved, info, pace);
        if (c1 < bestCost - 0.01) [best, bestCost, improved] = [moved, c1, true];
        if (i < j) {
          // 反轉 i..j 這一段（2-opt）
          const rev = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
          const c2 = cost(rev, info, pace);
          if (c2 < bestCost - 0.01) [best, bestCost, improved] = [rev, c2, true];
        }
      }
    }
  }
  return best;
}
