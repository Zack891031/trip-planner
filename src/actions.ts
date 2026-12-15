import { useStore } from './store';
import { buildPlan, planKey } from './plan/assign';
import { go, toast } from './ui';

/** 自動排行程並存起來；回傳排進去的景點數 */
export function buildItinerary() {
  const { spots, trip, setPlan, plan } = useStore.getState();
  const days = buildPlan(spots, trip);
  // 自己選過的交通方式保留下來（同一段路才會用到）
  setPlan({ days, builtAt: Date.now(), key: planKey(trip), legModes: plan?.legModes });
  return days.flat().length;
}

/** 從分類完的畫面直接到行程：還沒排過就先排好 */
export function goPlan() {
  if (!useStore.getState().plan) {
    const n = buildItinerary();
    toast(`排好了：${useStore.getState().trip.days} 天共 ${n} 個景點`);
  }
  go('plan');
}
