import { useUI } from './ui';

/**
 * 加入主畫面：偵測是不是已經從主畫面打開，還在瀏覽器裡的話教他加。
 * iPhone 主畫面上的 App 和 Safari 分開存資料（密碼、收藏都不會帶過去），
 * 所以第一次打開就提醒，免得在 Safari 裡做了一堆事才換過去。
 */

export type Where = 'ios' | 'ios-other' | 'android' | 'in-app' | 'desktop';

/** 已經是從主畫面（或安裝的 App）打開 */
export function isStandalone() {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches);
}

export function where(): Where {
  const ua = navigator.userAgent;
  // LINE、Facebook、Instagram、微信等 App 裡的瀏覽器：沒辦法加入主畫面
  if (/\bLine\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|Threads|KAKAOTALK/i.test(ua)) return 'in-app';
  if (/Android/.test(ua)) return 'android';
  // iPad 的 Safari 假裝是 Mac：用觸控點數分辨
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? 'ios-other' : 'ios';
  return 'desktop';
}

export const isLine = () => /\bLine\//i.test(navigator.userAgent);

/** Android Chrome 會給一個「安裝」事件，留著讓按鈕直接叫出系統的安裝視窗 */
interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferred: InstallEvent | null = null;
export const canPrompt = () => !!deferred;
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  useUI.setState({ installOpen: false });
  return outcome === 'accepted';
}

const SNOOZE = 'trip-install-snooze';
const WEEK = 7 * 24 * 3600_000;

/** 按「之後再說」：一週內不再自己跳出來（設定頁還是看得到） */
export function snoozeInstall() {
  try {
    localStorage.setItem(SNOOZE, String(Date.now()));
  } catch {
    /* 無痕模式存不了就算了 */
  }
}
const snoozed = () => {
  try {
    return Date.now() - Number(localStorage.getItem(SNOOZE) || 0) < WEEK;
  } catch {
    return false;
  }
};

/** 打開 App 時呼叫：手機瀏覽器裡、沒按過「之後再說」，等其他視窗都關了再跳出來 */
export function setupInstall() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    useUI.setState((s) => ({ installTick: s.installTick + 1 }));
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    useUI.setState({ installOpen: false });
  });
  if (isStandalone() || where() === 'desktop' || snoozed()) return;
  let tries = 0;
  const show = () => {
    const { keyOpen, tripSheet, installOpen, tourStep } = useUI.getState();
    // 其他視窗開著、或畫面上還有別的對話框：晚一點再試
    if (keyOpen || tripSheet || installOpen || tourStep !== null || document.querySelector('dialog[open]')) {
      if (++tries < 40) setTimeout(show, 1500);
      return;
    }
    useUI.setState({ installOpen: true });
  };
  setTimeout(show, 1800);
}
