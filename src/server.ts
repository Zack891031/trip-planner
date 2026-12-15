import { useStore } from './store';
import { useUI } from './ui';

/**
 * 架在自己伺服器上的時候（server/proxy.mjs）：金鑰放在伺服器，使用者輸入密碼就能用 AI。
 * 打開 App 時看看同一個網站有沒有 api/health；GitHub Pages 上沒有，就照舊用自己的金鑰。
 */

export interface ServerMe {
  name: string;
  usedUsd: number;
  limitUsd: number | null;
  month: string;
}

/** 給 Anthropic SDK 的 baseURL（SDK 會接上 /v1/messages） */
export const apiBase = () => new URL('api', document.baseURI).href;

export async function detectServer() {
  try {
    const r = await fetch(new URL('api/health', document.baseURI), { cache: 'no-store' });
    const ok = r.ok && (await r.json())?.mode === 'proxy';
    useUI.setState({ server: ok });
    const pw = useStore.getState().settings.serverPassword;
    if (ok && pw) await checkPassword(pw).catch(() => useUI.setState({ me: null }));
  } catch {
    useUI.setState({ server: false });
  }
}

/** 確認密碼，順便拿到這個月用了多少 */
export async function checkPassword(password: string): Promise<ServerMe> {
  const r = await fetch(new URL('api/me', document.baseURI), { headers: { 'x-trip-password': password }, cache: 'no-store' });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error?.message ?? `伺服器錯誤（${r.status}）`);
  useUI.setState({ me: j });
  return j as ServerMe;
}

/** 呼叫 AI 用的身分：有伺服器就用密碼，不然用自己的金鑰 */
export type Auth = string | { base: string; password: string };
export function currentAuth(): Auth {
  const s = useStore.getState().settings;
  return useUI.getState().server && s.serverPassword ? { base: apiBase(), password: s.serverPassword } : s.apiKey;
}
