import { create } from 'zustand';
import { useStore } from './store';

/** 不需要存起來的畫面狀態：提示訊息、彈出視窗、背景工作 */

export interface ToastAction {
  label: string;
  run: () => void;
}
interface Toast {
  text: string;
  kind: 'ok' | 'err';
  action?: ToastAction;
}

interface UI {
  toast: Toast | null;
  /** 等使用者輸入金鑰後要繼續做的事 */
  keyPending: (() => void) | null;
  keyOpen: boolean;
  /** 旅行設定：setup = 第一次建立（分步驟），edit = 之後調整 */
  tripSheet: 'setup' | 'edit' | null;
  /** 正在處理的文章 */
  job: { id: string; stage: string } | null;
  nearbyBusy: boolean;
  /** 「今天」預覽哪一天；null = 依今天的日期 */
  todayDay: number | null;
  /** 鐵路網載入後加一，讓畫面重新計算交通時間 */
  rail: number;
  /** 這個網站有轉送伺服器（金鑰在伺服器，輸入密碼就能用 AI） */
  server: boolean;
  /** 伺服器上的身分和這個月的用量 */
  me: { name: string; usedUsd: number; limitUsd: number | null; month: string } | null;
  /** 加入主畫面的教學 */
  installOpen: boolean;
  /** Android 可以直接安裝時加一，讓教學換成「安裝」按鈕 */
  installTick: number;
  /** 使用教學進行到第幾步；null = 沒在看 */
  tourStep: number | null;
}

export const useUI = create<UI>()(() => ({
  toast: null,
  keyPending: null,
  keyOpen: false,
  tripSheet: null,
  job: null,
  nearbyBusy: false,
  todayDay: null,
  rail: 0,
  server: false,
  me: null,
  installOpen: false,
  installTick: 0,
  tourStep: null,
}));

let timer = 0;
export function toast(text: string, kind: 'ok' | 'err' = 'ok', action?: ToastAction) {
  useUI.setState({ toast: { text, kind, action } });
  clearTimeout(timer);
  timer = window.setTimeout(() => useUI.setState({ toast: null }), action ? 8000 : kind === 'err' ? 7000 : 3500);
}
export const closeToast = () => useUI.setState({ toast: null });

/** 有金鑰就直接做；沒有就先跳出輸入金鑰的視窗，存好後接著做 */
export function withKey(then: () => void) {
  const s = useStore.getState().settings;
  if (useUI.getState().server ? s.serverPassword : s.apiKey) return then();
  useUI.setState({ keyOpen: true, keyPending: then });
}

export const openTrip = (mode: 'setup' | 'edit' = 'edit') => useUI.setState({ tripSheet: mode });

export type Route = 'today' | 'explore' | 'collect' | 'spots' | 'plan' | 'settings';
export const go = (r: Route) => {
  if (location.hash.slice(1) !== r) location.hash = r;
};
export const currentRoute = () => location.hash.slice(1);
