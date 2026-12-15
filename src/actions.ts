import { useStore } from './store';
import { buildPlan, planKey } from './plan/assign';
import { go, toast } from './ui';
import type { Spot, Status } from './types';

/** 必去、可去景點目前的分類：行程用它判斷哪些是新的 */
export const goingStatuses = (spots: Spot[]) =>
  Object.fromEntries(spots.filter((s) => s.status === 'must' || s.status === 'maybe').map((s) => [s.id, s.status])) as Record<string, Status>;

/** 自動排整趟行程並存起來（固定的景點不動）；回傳排進去的景點數 */
export function buildItinerary() {
  const { spots, trip, setPlan, plan } = useStore.getState();
  const pins = plan?.pins ?? {};
  const days = buildPlan(spots, trip, pins);
  // 自己選過的交通方式保留下來（同一段路才會用到）
  setPlan({ days, builtAt: Date.now(), key: planKey(trip), legModes: plan?.legModes, pins: keepPins(pins, days), known: goingStatuses(spots), changes: [] });
  return days.flat().length;
}

/** 只留下還在行程裡、而且在同一天的固定 */
export const keepPins = (pins: Record<string, number>, days: string[][]) =>
  Object.fromEntries(Object.entries(pins).filter(([id, d]) => days[d]?.includes(id)));

/** 從分類完的畫面直接到行程：還沒排過就先排好 */
export function goPlan() {
  if (!useStore.getState().plan) {
    const n = buildItinerary();
    toast(`排好了：${useStore.getState().trip.days} 天共 ${n} 個景點`);
  }
  go('plan');
}
