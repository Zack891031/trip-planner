import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { BetaContentBlockParam, BetaMessageParam, BetaToolUnion } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { z } from 'zod';
import { CATEGORIES, type Spot } from './types';
import { usdOf, type Usage } from './cost';
import type { Auth } from './server';

/** 每次 API 回應都回報用量（失敗的請求也照樣計費） */
export type OnUsage = (u: { model: string; input: number; output: number; usd: number }) => void;

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5（最準，預設）' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5（較便宜）' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5（最便宜）' },
];

const SpotOut = z.object({
  nameZh: z.string().describe('繁體中文名稱（台灣常用譯名）'),
  nameJa: z.string().describe('日文正式名稱，用來在地圖上搜尋，例如「清水寺」「伏見稲荷大社」'),
  city: z.string().describe('所在城市，例如「京都市」「大阪市」'),
  area: z.string().describe('城市內的區域，例如「東山」「難波」「嵐山」'),
  category: z.enum(CATEGORIES),
  summary: z.string().describe('兩到三句繁體中文介紹：這是什麼地方、為什麼值得去。寫得讓人想去，但不要誇大'),
  highlights: z
    .array(z.string())
    .describe('2~3 個具體看點，每個 20 字內，例如「清水舞台俯瞰京都市區」「音羽之瀧三道泉水」「春秋夜間點燈」。不要寫「很漂亮」「很有名」這種空泛的話'),
  quote: z.string().describe('文章中提到這個地點的原句（逐字摘錄，30 字內）；周邊推薦則寫推薦理由'),
  take: z
    .string()
    .describe('作者對這裡的評價，一句話 40 字內，好壞都照實寫，例如「人超多，建議 8 點前到」「抹茶霜淇淋普通，不用特地排」；周邊推薦則寫推薦理由'),
  tips: z
    .array(z.string())
    .describe('0~4 個實用小撇步，每個 30 字內：怎麼去最順（哪站下車、哪個出口）、從哪個入口進、必吃必買、怎麼避開人潮'),
  ticket: z.string().nullable().describe('門票或大約花費，例如「成人 ¥500」「拉麵一碗約 ¥1,000」；免費寫「免費」；不確定為 null'),
  stayMinutes: z.number().describe('建議停留分鐘數'),
  reservation: z.string().nullable().describe('是否需要預約或購票，需要的話寫明提早多久；不需要則為 null'),
  closedDays: z.string().nullable().describe('公休日或特殊營業時間；不確定則為 null'),
  bestTime: z.string().nullable().describe('最佳造訪時段或季節；沒有特別則為 null'),
  openHours: z.string().nullable().describe('一般營業時間，格式「9:00-17:00」；24 小時開放或不確定則為 null'),
  lat: z.number().describe('緯度（盡量精確）'),
  lng: z.number().describe('經度（盡量精確）'),
});

const ExtractOut = z.object({
  articleTitle: z.string().describe('文章標題；沒有標題就用十字內摘要'),
  spots: z.array(SpotOut),
});

const NearbyOut = z.object({
  spots: z.array(
    SpotOut.extend({
      nearOf: z.string().describe('這是哪個必去景點附近（照抄清單中的 nameZh）'),
      walkMinutes: z.number().describe('從該必去景點步行或搭車的大約分鐘數'),
    }),
  ),
});

/**
 * 伺服器在等 Claude 回覆時會先回 200、送空白保持連線（Cloudflare 100 秒沒回應就會斷），
 * 真正的狀態碼放在最後 JSON 的 trip_status 裡，這裡還原回去，SDK 才能照常處理錯誤。
 */
async function proxyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const r = await fetch(input, init);
  if (r.status !== 200) return r;
  const text = await r.text();
  let status = 200;
  try {
    const j = JSON.parse(text);
    if (typeof j?.trip_status === 'number') status = j.trip_status;
  } catch {
    // 不是 JSON 就原樣交給 SDK
  }
  return new Response(text, { status, headers: r.headers });
}

function client(apiKey: Auth) {
  // 架在自己伺服器上：送到伺服器，由伺服器加上金鑰（瀏覽器裡沒有金鑰）
  if (typeof apiKey === 'object')
    return new Anthropic({
      apiKey: 'on-server',
      baseURL: apiKey.base,
      defaultHeaders: { 'x-trip-password': apiKey.password },
      fetch: proxyFetch,
      dangerouslyAllowBrowser: true,
    });
  if (!apiKey) throw new Error('請先到「設定」輸入 Claude API 金鑰');
  // 個人自用：金鑰只存在你自己的瀏覽器，直接從瀏覽器呼叫 API
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

const EXTRACT_SYSTEM = `你是日本自由行的規劃助手。使用者會給你一篇旅遊文章（可能來自 Dcard、PTT、部落格、小紅書），請找出文中提到、旅客可以實際前往的具體地點。

規則：
- 只收具體地點：景點、寺社、商店、餐廳、咖啡廳、市場、展望台、體驗活動等。「京都」「關西」「日本」這類大範圍地名不要收。
- 交通站點與飯店只在文章把它當成景點推薦時才收。
- 文章中負評或作者說不推薦的地點，仍然收錄，但在 summary 註明作者評價不佳。
- nameJa 請用日文官方名稱，座標請盡量精確（會用來畫地圖和排路線）。
- summary、highlights 要具體、讓人有畫面，讀了會想去；take 照實寫作者的看法，包含缺點。
- highlights、tips、ticket 以文章內容為主，可以用你確定的知識補充；不確定的資訊（價格、營業時間、交通）寧可不寫，不要猜。
- 如果地點與「已存在的景點」清單中某項是同一個地方，nameJa 必須和清單中的寫法完全一致，方便合併。
- 所有說明一律使用繁體中文（台灣用語）。
- 內容可能是網頁轉成的文字（含選單、廣告、留言）或手機截圖，只根據文章本文與留言中實際推薦的地點萃取。
- 如果拿到的不是旅遊文章（例如登入頁、驗證頁、錯誤頁），articleTitle 寫「無法讀取」，spots 回傳空陣列。`;

function extractText(content: { type: string }[]) {
  return content
    .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
}

async function runParsed<T>(
  apiKey: Auth,
  model: string,
  system: string,
  userContent: string | BetaContentBlockParam[],
  format: ReturnType<typeof betaZodOutputFormat<z.ZodType<T>>>,
  tools: BetaToolUnion[] | undefined,
  onUsage: OnUsage,
): Promise<T> {
  const c = client(apiKey);
  const messages: BetaMessageParam[] = [{ role: 'user', content: userContent }];
  // 伺服器端工具（網頁讀取）可能會暫停回合，最多接續 4 次
  for (let i = 0; i < 5; i++) {
    const res = await c.beta.messages.parse({
      model,
      max_tokens: 16000,
      system,
      messages,
      tools,
      output_config: { effort: 'medium', format },
      ...(model.startsWith('claude-haiku')
        ? {}
        : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    const u = res.usage as Usage;
    onUsage({
      model: res.model,
      input: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
      output: u.output_tokens,
      usd: usdOf(u, res.model, model),
    });
    if (res.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: res.content });
      continue;
    }
    if (res.stop_reason === 'refusal') throw new Error('AI 拒絕處理這段內容');
    if (res.stop_reason === 'max_tokens') throw new Error('文章太長，回覆被截斷了，請把文章拆成幾段分別貼上');
    if (!res.parsed_output) {
      throw new Error('AI 回覆格式不正確：' + extractText(res.content).slice(0, 200));
    }
    return res.parsed_output as T;
  }
  throw new Error('讀取網頁太久，請改用貼上文章內容');
}

export type ExtractedSpot = Omit<Spot, 'id' | 'createdAt' | 'status' | 'geo'>;

export const UNREADABLE = '無法讀取';

export async function extractSpots(opts: {
  apiKey: Auth;
  model: string;
  articleId: string;
  /** 文章文字（貼上或由讀取服務取得） */
  text?: string;
  url?: string;
  /** 截圖（base64 JPEG） */
  images?: string[];
  /** 沒有文字時，讓 Claude 自己用 web_fetch 讀網址 */
  fetchUrl?: boolean;
  existing: Pick<Spot, 'nameZh' | 'nameJa'>[];
  onUsage: OnUsage;
}): Promise<{ title: string; spots: ExtractedSpot[] }> {
  const existing = opts.existing.length
    ? opts.existing.map((s) => `- ${s.nameZh}（${s.nameJa}）`).join('\n')
    : '（目前沒有）';
  const head = `已存在的景點：\n${existing}\n\n`;
  let content: string | BetaContentBlockParam[];
  let tools: BetaToolUnion[] | undefined;
  if (opts.images?.length) {
    content = [
      ...opts.images.map(
        (data): BetaContentBlockParam => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }),
      ),
      { type: 'text', text: `${head}以上是一篇旅遊文章的手機截圖（依順序，長截圖已切成多段且有少量重疊）。請萃取其中的地點。` },
    ];
  } else if (opts.text?.trim()) {
    content = `${head}<article${opts.url ? ` url="${opts.url}"` : ''}>\n${opts.text}\n</article>`;
  } else if (opts.url && opts.fetchUrl) {
    content = `${head}請先用 web_fetch 讀取這篇文章：${opts.url}\n讀不到內容的話，articleTitle 寫「${UNREADABLE}」，spots 回傳空陣列。`;
    tools = [{ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 2 }];
  } else {
    throw new Error('沒有可以讀的內容');
  }

  const out = await runParsed(opts.apiKey, opts.model, EXTRACT_SYSTEM, content, betaZodOutputFormat(ExtractOut), tools, opts.onUsage);
  return {
    title: out.articleTitle,
    spots: out.spots.map(({ quote, take, ...s }) => ({
      ...s,
      mentions: [{ articleId: opts.articleId, quote, take }],
      source: 'article' as const,
    })),
  };
}

export async function suggestNearby(opts: {
  apiKey: Auth;
  model: string;
  must: Pick<Spot, 'nameZh' | 'nameJa' | 'city' | 'area'>[];
  known: Pick<Spot, 'nameZh' | 'nameJa'>[];
  perSpot: number;
  onUsage: OnUsage;
}): Promise<ExtractedSpot[]> {
  const must = opts.must.map((s) => `- ${s.nameZh}（${s.nameJa}，${s.city}${s.area}）`).join('\n');
  const known = opts.known.map((s) => s.nameJa).join('、') || '（無）';
  const out = await runParsed(
    opts.apiKey,
    opts.model,
    `你是熟悉日本的在地嚮導。針對使用者的必去景點，推薦「順路、值得一去」的周邊地點：步行或一站車程內、評價好、有特色。
混合不同類型（吃的、拍照點、小店、咖啡甜點），避開過度觀光化的陷阱店。不要推薦使用者已知清單中的地點。
說明一律使用繁體中文（台灣用語），quote 和 take 欄位寫一句推薦理由。highlights 要具體、讓人有畫面；tips、ticket 不確定就不要寫。座標請盡量精確。`,
    `必去景點：\n${must}\n\n使用者已知、不要重複推薦：${known}\n\n每個必去景點推薦 ${opts.perSpot} 個周邊地點。`,
    betaZodOutputFormat(NearbyOut),
    undefined,
    opts.onUsage,
  );
  return out.spots.map(({ quote, take, ...s }) => ({
    ...s,
    mentions: [{ articleId: 'ai-nearby', quote, take }],
    source: 'nearby' as const,
  }));
}

const SearchOut = z.object({
  spots: z.array(SpotOut),
});

/** 探索裡搜尋不到時，請 AI 找：具體地名就找那個地方；關鍵字（例如「山葵」「夜景」）就推薦幾個最值得去的 */
export async function searchSpots(opts: {
  apiKey: Auth;
  model: string;
  query: string;
  known: Pick<Spot, 'nameZh' | 'nameJa'>[];
  onUsage: OnUsage;
}): Promise<ExtractedSpot[]> {
  const known = opts.known.map((s) => s.nameJa).join('、') || '（無）';
  const out = await runParsed(
    opts.apiKey,
    opts.model,
    `你是熟悉日本的在地嚮導。使用者在旅行 App 裡搜尋日本的地點。
- 搜尋的是具體地名（景點、店名、車站、商圈）：回傳那個地方（同名的有好幾個就都列出，最多 3 個），不要再附加其他推薦。
- 搜尋的是關鍵字或主題（例如「山葵」「夜景」「抹茶甜點 京都」）：推薦 3~6 個最值得去、真實存在的具體地點。
- 只回傳在日本、你確定存在的地點；不確定就不要列。完全找不到就回傳空陣列。
- 不要重複使用者已經有的地點。
說明一律使用繁體中文（台灣用語），quote 和 take 欄位寫一句推薦理由。highlights 要具體、讓人有畫面；tips、ticket 不確定就不要寫。座標請盡量精確。`,
    `搜尋：${opts.query}\n\n使用者已經有的地點：${known}`,
    betaZodOutputFormat(SearchOut),
    undefined,
    opts.onUsage,
  );
  return out.spots.map(({ quote, take, ...s }) => ({
    ...s,
    mentions: [{ articleId: 'ai-search', quote, take }],
    source: 'search' as const,
  }));
}

export function describeError(e: unknown): string {
  // 伺服器（server/proxy.mjs）自己的錯誤：密碼不對、額度用完、太頻繁
  const proxied = e instanceof Anthropic.APIError ? (e.error as { error?: { type?: string; message?: string } } | undefined)?.error : undefined;
  if (proxied?.type === 'trip_proxy' && proxied.message) return proxied.message;
  if (e instanceof Anthropic.AuthenticationError) return 'API 金鑰無效，請到「設定」檢查';
  if (e instanceof Anthropic.PermissionDeniedError) return '這把金鑰沒有使用此模型的權限';
  if (e instanceof Anthropic.RateLimitError) return '請求太頻繁或額度不足，稍後再試';
  if (e instanceof Anthropic.BadRequestError) return '請求被拒絕：' + e.message;
  if (e instanceof Anthropic.APIConnectionError) return '連不上 Claude API，請檢查網路';
  if (e instanceof Anthropic.APIError) return `API 錯誤（${e.status}）：${e.message}`;
  return e instanceof Error ? e.message : String(e);
}
