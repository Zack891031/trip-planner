import { registerSW } from 'virtual:pwa-register';

/**
 * 讓 App 自己更新到最新版。
 * iPhone 加到主畫面的 App 切回來時不會重新載入頁面，只靠預設的註冊方式可能好幾天都卡在舊版，
 * 所以每次切回 App、以及每小時，都去檢查有沒有新版；有的話新版接手後自動重新整理
 * （資料都存在手機裡，重新整理不會不見）。
 */
export function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  let last = 0;
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => {
        if (Date.now() - last < 60_000 || !navigator.onLine) return;
        last = Date.now();
        reg.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
      setInterval(check, 60 * 60_000);
    },
  });
}
