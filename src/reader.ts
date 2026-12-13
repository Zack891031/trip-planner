/** 從分享文字中找出第一個網址（Dcard、PTT 分享時常是「標題 + 網址」） */
export function findUrl(s: string | null | undefined): string | null {
  const m = s?.match(/https?:\/\/[^\s<>"'「」]+/);
  return m ? m[0].replace(/[),.。，、）]+$/, '') : null;
}

/** 這些網站要登入才看得到內容，連結讀不到，直接建議改用截圖 */
const LOGIN_WALLED = [/xiaohongshu\.com/, /xhslink\.com/, /instagram\.com/, /facebook\.com/, /threads\.net/];

export function needsScreenshot(url: string) {
  return LOGIN_WALLED.some((r) => r.test(url));
}

const BLOCK_MARKERS = [
  'Just a moment',
  'Attention Required',
  'cf-browser-verification',
  'Verify you are human',
  'Access denied',
  '403 Forbidden',
  'Enable JavaScript and cookies',
  '請先登入',
];

export class ReadError extends Error {}

/**
 * 透過 Jina Reader（r.jina.ai）把網頁轉成純文字。
 * 它在伺服器端用瀏覽器開網頁，而且允許從網頁直接呼叫，所以手機上的 App 也能用。
 */
export async function readViaJina(url: string, signal?: AbortSignal): Promise<{ title: string; text: string }> {
  const res = await fetch('https://r.jina.ai/' + url, { signal });
  if (!res.ok) throw new ReadError(`讀取服務回應 ${res.status}`);
  const raw = await res.text();
  const title = raw.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? '';
  const body = raw.includes('Markdown Content:') ? raw.split('Markdown Content:').slice(1).join('Markdown Content:') : raw;
  const text = body.trim();
  if (BLOCK_MARKERS.some((m) => raw.includes(m)) || text.length < 200) {
    throw new ReadError('網站擋下了讀取');
  }
  return { title, text };
}

/** 把截圖縮放並切段：長截圖切成多張，避免整張縮小後字看不清楚 */
export async function prepareScreenshots(files: File[], maxImages = 20): Promise<string[]> {
  const W = 1000;
  const H = 1800;
  const out: string[] = [];
  for (const f of files) {
    const bmp = await createImageBitmap(f);
    const scale = Math.min(1, W / bmp.width);
    const w = Math.round(bmp.width * scale);
    const total = Math.round(bmp.height * scale);
    // 每段之間重疊 80px，避免一行字剛好被切在中間
    for (let y = 0; y < total && out.length < maxImages; y += H - 80) {
      const h = Math.min(H, total - y);
      if (h < 120 && y > 0) break;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(bmp, 0, y / scale, bmp.width, h / scale, 0, 0, w, h);
      out.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      if (y + h >= total) break;
    }
    bmp.close();
    if (out.length >= maxImages) break;
  }
  return out;
}
