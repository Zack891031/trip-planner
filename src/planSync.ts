import { useEffect } from 'react';
import { useStore } from './store';
import { useUI } from './ui';
import { buildPlan, placeSpots, planCost, planKey } from './plan/assign';
import { dayInfos } from './plan/time';
import { goingStatuses, keepPins } from './actions';
import type { PlanChange, Spot } from './types';

/**
 * 行程自動更新：排好行程之後，分類改了、加了新景點、旅行設定改了，都會自動反映到行程。
 * - 新的必去、可去：插進最順的那天，其他景點的順序不動
 * - 改成不去或刪掉：從行程拿掉
 * - 天數、節奏、時間改了：整趟重排，固定的景點不動
 * 改了什麼記在 plan.changes，行程頁上方會列出來。
 */
export function usePlanSync() {
  useEffect(() => {
    let t = 0;
    const later = () => {
      clearTimeout(t);
      // 連續分類很多張時，等停下來再一起排
      t = window.setTimeout(sync, 500);
    };
    const off1 = useStore.subscribe((s, p) => {
      if (s.spots !== p.spots || s.trip !== p.trip || s.plan !== p.plan) later();
    });
    // 旅行設定打開時先不動，關掉後再一次重排
    const off2 = useUI.subscribe((s, p) => {
      if (p.tripSheet && !s.tripSheet) later();
    });
    later();
    return () => {
      off1();
      off2();
      clearTimeout(t);
    };
  }, []);
}

const MAX_CHANGES = 20;
const skipped = (s: Spot, at: number): PlanChange => ({ text: `${s.nameZh}（可去）沒有順路又不會太累的天，先放在「還沒排進去」`, at, spot: s.id });
const placedIn = (s: Spot, d: number, at: number): PlanChange => ({ text: `${s.nameZh}（${s.status === 'must' ? '必去' : '可去'}）排進第 ${d + 1} 天`, at, day: d, spot: s.id, added: true });
const isGoing = (s?: Spot) => !!s && (s.status === 'must' || s.status === 'maybe');

export function sync() {
  const { plan, spots, trip, setPlan } = useStore.getState();
  if (!plan || useUI.getState().tripSheet) return;
  const now = Date.now();
  const log = (list: PlanChange[]) => {
    let prev = plan.changes ?? [];
    const fresh: PlanChange[] = [];
    for (const c of list) {
      const old = c.spot ? prev.find((o) => o.spot === c.spot) : undefined;
      if (old) prev = prev.filter((o) => o !== old);
      // 剛排進去又被拿掉：等於沒變
      if (old?.added && c.removed) continue;
      fresh.push(c);
    }
    return [...fresh, ...prev].slice(0, MAX_CHANGES);
  };
  const infos = dayInfos(trip);

  // 旅行設定改了：整趟重排，固定的景點不動
  if (plan.key !== planKey(trip)) {
    const pins = Object.fromEntries(Object.entries(plan.pins ?? {}).filter(([id, d]) => d < infos.length && spots.some((s) => s.id === id)));
    // 之前被拿掉、沒排進去的景點，分類沒變就不加回來
    const inPlan = new Set(plan.days.flat());
    const pool = spots.filter((s) => !(plan.known?.[s.id] === s.status && !inPlan.has(s.id)));
    const built = buildPlan(pool, trip, pins);
    // 景點組合沒變的日子，保留原本的順序
    const days = built.map((d) => plan.days.find((o) => o.length === d.length && o.every((id) => d.includes(id))) ?? d);
    const kept = keepPins(pins, days);
    const n = Object.keys(kept).length;
    setPlan({
      ...plan,
      days,
      key: planKey(trip),
      pins: kept,
      known: goingStatuses(spots),
      builtAt: now,
      changes: log([{ text: `旅行設定改了，整趟重新排過${n ? `（固定的 ${n} 個景點沒動）` : ''}`, at: now }]),
    });
    return;
  }

  // 舊的行程沒有記錄考慮過哪些景點：以目前的狀態為準，不去動它
  if (!plan.known) {
    setPlan({ ...plan, known: goingStatuses(spots) });
    return;
  }

  const before = plan.known;
  const byId = new Map(spots.map((s) => [s.id, s]));
  const changes: PlanChange[] = [];
  let changed = false;
  const pins: Record<string, number> = { ...plan.pins };

  // 改成不去、刪掉的：從行程拿掉
  let days = plan.days.map((d, i) =>
    d.filter((id) => {
      const s = byId.get(id);
      if (isGoing(s)) return true;
      changed = true;
      delete pins[id];
      if (s) changes.push({ text: `${s.nameZh} 改成${s.status === 'skip' ? '不去' : '未分類'}，從第 ${i + 1} 天拿掉`, at: now, spot: s.id, removed: true });
      return false;
    }),
  );

  // 新的、或分類改過的必去和可去：排進去
  const inPlan = new Set(days.flat());
  const fresh = spots.filter((s) => isGoing(s) && !inPlan.has(s.id) && before[s.id] !== s.status);
  if (fresh.length) {
    changed = true;
    // 方案 A：只把新景點插進去，其他都不動
    const a = placeSpots(days, fresh, spots, trip);
    // 方案 B：整趟重新分配（固定的不動；之前被拿掉、沒排進去的不會加回來）
    const freshIds = new Set(fresh.map((s) => s.id));
    const left = new Set(Object.keys(before).filter((id) => !inPlan.has(id) && !freshIds.has(id)));
    const pool = spots.filter((s) => !left.has(s.id));
    const b = buildPlan(pool, trip, pins);
    // 重新分配要明顯比較順（省下約 40 分鐘以上）才採用
    if (planCost(b, pool, trip) < planCost(a.days, pool, trip) - 40) {
      // 景點組合沒變的日子，保留原本（可能手動調過）的順序
      const next = b.map((d) => a.days.find((o) => o.length === d.length && o.every((id) => d.includes(id))) ?? d);
      const dayOf = (list: string[][], id: string) => list.findIndex((d) => d.includes(id));
      for (const s of fresh) {
        const d = dayOf(next, s.id);
        changes.push(d >= 0 ? placedIn(s, d, now) : skipped(s, now));
      }
      const moved = days.flat().filter((id) => byId.has(id) && dayOf(days, id) !== dayOf(next, id));
      if (moved.length > 4) changes.push({ text: `為了排得順，重新分配了 ${moved.length} 個景點（固定的沒動）`, at: now });
      else
        for (const id of moved) {
          const d = dayOf(next, id);
          changes.push(
            d >= 0
              ? { text: `${byId.get(id)!.nameZh} 從第 ${dayOf(days, id) + 1} 天移到第 ${d + 1} 天，比較順路`, at: now, day: d, spot: id }
              : { text: `${byId.get(id)!.nameZh}（可去）移出行程，放在「還沒排進去」`, at: now, spot: id },
          );
        }
      days = next;
    } else {
      days = a.days;
      for (const s of fresh) {
        const d = a.placed.get(s.id) ?? -1;
        changes.push(d >= 0 ? placedIn(s, d, now) : skipped(s, now));
      }
    }
  }

  const known = goingStatuses(spots);
  const knownChanged = JSON.stringify(known) !== JSON.stringify(before);
  if (!changed && !knownChanged) return;
  setPlan({ ...plan, days, pins, known, changes: changes.length ? log(changes) : plan.changes });
}
