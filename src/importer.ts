import { isSamePlace, useStore } from './store';
import { currentRoute, go, toast, useUI, withKey } from './ui';
import { UNREADABLE, describeError, extractSpots, searchSpots, suggestNearby } from './ai';
import { ReadError, needsScreenshot, prepareScreenshots, readViaJina } from './reader';
import { twd } from './cost';
import { currentAuth } from './server';
import type { Article, Spot } from './types';

/**
 * 加入文章、找周邊推薦：放在畫面外面，換頁時不會中斷；
 * 做完時不在「收集」頁的話，提示訊息附一個「去分類」。
 */

export const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48);
export const SCREENSHOT_TIP = '這個網站擋下了讀取。請在手機上把文章截圖（可用長截圖），改用「傳截圖」。';

const S = () => useStore.getState();
const stage = (id: string, text: string) => useUI.setState({ job: { id, stage: text } });
const busy = () => !!useUI.getState().job;

function meter(id: string) {
  const m = {
    usd: 0,
    onUsage: (u: { model: string; input: number; output: number; usd: number }) => {
      m.usd += u.usd;
      const title = S().articles.find((a) => a.id === id)?.title ?? '文章';
      S().addUsage({ ...u, kind: 'extract', articleId: id, label: title });
    },
  };
  return m;
}

const sortAction = () => (currentRoute() === 'collect' ? undefined : { label: '去分類', run: () => go('collect') });

function finish(id: string, out: Awaited<ReturnType<typeof extractSpots>>, usd: number, patch: Partial<Article> = {}) {
  const r = S().mergeSpots(out.spots);
  S().updateArticle(id, { title: out.title, extractedAt: Date.now(), spotCount: out.spots.length, error: undefined, ...patch });
  const cost = twd(usd, S().settings.usdTwd);
  if (!out.spots.length) return toast(`這篇文章裡沒有找到具體地點，花費 ${cost}`);
  const text = r.added
    ? `找到 ${out.spots.length} 個地點，${r.added} 個是新的${r.merged ? `，${r.merged} 個已經有了（合併評價）` : ''}。花費 ${cost}`
    : `找到 ${out.spots.length} 個地點，都已經在清單裡，合併了評價和小撇步。花費 ${cost}`;
  toast(text, 'ok', r.added ? sortAction() : undefined);
}

function fail(id: string, msg: string) {
  S().updateArticle(id, { error: msg });
  toast(msg, 'err');
}

const common = () => ({ apiKey: currentAuth(), model: S().settings.model, existing: S().spots });

/** 網址 → 先用 Jina Reader 讀，讀不到再請 Claude 自己讀，都失敗就建議截圖。回傳 false 代表要改傳截圖 */
export function importLink(url: string, articleId?: string): boolean {
  if (needsScreenshot(url)) {
    toast('小紅書、IG、FB 需要登入才看得到內容，請改用「傳截圖」', 'err');
    return false;
  }
  withKey(() => runLink(url, articleId));
  return true;
}

async function runLink(url: string, articleId?: string) {
  if (busy()) return toast('上一篇還在處理，好了再加', 'err');
  const id = articleId ?? S().addArticle({ title: shortUrl(url), url, text: '', kind: 'link' });
  const m = meter(id);
  try {
    let text = '';
    if (S().settings.useJina) {
      stage(id, '讀取網頁中…');
      try {
        const r = await readViaJina(url);
        text = r.text;
        S().updateArticle(id, { text, title: r.title || shortUrl(url), fetchedBy: 'jina' });
      } catch (e) {
        if (!(e instanceof ReadError) && !(e instanceof TypeError)) throw e;
      }
    }
    stage(id, text ? 'AI 整理景點中…' : 'AI 讀取網頁並整理中…');
    let out = await extractSpots({ ...common(), articleId: id, text, url, fetchUrl: !text, onUsage: m.onUsage });
    let fetchedBy: Article['fetchedBy'] = text ? 'jina' : 'claude';
    if (out.title === UNREADABLE && text) {
      // 讀取服務拿到的是驗證頁之類的內容，換 Claude 自己讀一次
      stage(id, 'AI 讀取網頁並整理中…');
      out = await extractSpots({ ...common(), articleId: id, url, fetchUrl: true, onUsage: m.onUsage });
      fetchedBy = 'claude';
      S().updateArticle(id, { text: '' });
    }
    if (out.title === UNREADABLE) return fail(id, SCREENSHOT_TIP);
    finish(id, out, m.usd, { fetchedBy });
  } catch (e) {
    fail(id, describeError(e));
  } finally {
    useUI.setState({ job: null });
  }
}

export function importText(body: string, url?: string, articleId?: string) {
  withKey(async () => {
    if (busy()) return toast('上一篇還在處理，好了再加', 'err');
    const id = articleId ?? S().addArticle({ title: body.slice(0, 24), url, text: body, kind: 'text' });
    stage(id, 'AI 整理景點中…');
    const m = meter(id);
    try {
      const out = await extractSpots({ ...common(), articleId: id, text: body, url, onUsage: m.onUsage });
      finish(id, out, m.usd);
    } catch (e) {
      fail(id, describeError(e));
    } finally {
      useUI.setState({ job: null });
    }
  });
}

export function importImages(list: File[]) {
  withKey(async () => {
    if (busy()) return toast('上一篇還在處理，好了再加', 'err');
    const id = S().addArticle({ title: `${list.length} 張截圖`, text: '', kind: 'images' });
    stage(id, '處理截圖中…');
    const m = meter(id);
    try {
      const images = await prepareScreenshots(list);
      S().updateArticle(id, { imageCount: images.length });
      stage(id, `AI 看圖整理中（${images.length} 張）…`);
      const out = await extractSpots({ ...common(), articleId: id, images, onUsage: m.onUsage });
      if (out.title === UNREADABLE) return fail(id, '截圖裡看不出是旅遊文章，請確認截到的是文章內容');
      finish(id, out, m.usd);
    } catch (e) {
      fail(id, describeError(e));
    } finally {
      useUI.setState({ job: null });
    }
  });
}

export function retryArticle(a: Article) {
  if (a.text) importText(a.text, a.url, a.id);
  else if (a.url) importLink(a.url, a.id);
}

/**
 * 附近值得順路去的地方，加進來變成新的卡片。
 * 預設找全部必去景點附近；around = 只找這些景點附近（例如行程某一天的空檔）。
 */
export function findNearby(opts: { around?: Spot[]; label?: string; done?: (added: number) => string } = {}) {
  const must = opts.around ?? S().spots.filter((s) => s.status === 'must');
  if (!must.length) return toast('先把至少一個景點標成「必去」', 'err');
  withKey(async () => {
    if (useUI.getState().nearbyBusy) return;
    useUI.setState({ nearbyBusy: true });
    let usd = 0;
    try {
      const out = await suggestNearby({
        apiKey: currentAuth(),
        model: S().settings.model,
        must,
        known: S().spots,
        perSpot: opts.around ? 2 : must.length > 8 ? 2 : 3,
        onUsage: (u) => {
          usd += u.usd;
          S().addUsage({ ...u, kind: 'nearby', label: `周邊推薦（${opts.label ?? `${must.length} 個必去`}）` });
        },
      });
      const r = S().mergeSpots(out);
      const cost = twd(usd, S().settings.usdTwd);
      if (opts.done) toast(`${opts.done(r.added)}，花費 ${cost}`);
      else if (!r.added) toast(`附近沒有找到新的推薦，花費 ${cost}`);
      else toast(`找到 ${r.added} 個順路的景點，花費 ${cost}`, 'ok', sortAction());
    } catch (e) {
      toast(describeError(e), 'err');
    } finally {
      useUI.setState({ nearbyBusy: false });
    }
  });
}

/**
 * 探索的搜尋找不到時請 AI 找：找到的地點加進清單（未分類的卡片），回傳這些景點給搜尋畫面顯示。
 * 失敗時回傳 null（已經顯示錯誤訊息）。
 */
export function aiSearch(query: string, done: (found: Spot[] | null) => void) {
  withKey(async () => {
    let usd = 0;
    try {
      const out = await searchSpots({
        apiKey: currentAuth(),
        model: S().settings.model,
        query,
        known: S().spots,
        onUsage: (u) => {
          usd += u.usd;
          S().addUsage({ ...u, kind: 'search', label: `搜尋「${query}」` });
        },
      });
      S().mergeSpots(out);
      const all = S().spots;
      const found = out.map((o) => all.find((s) => isSamePlace(s, o))).filter((s): s is Spot => !!s);
      toast(found.length ? `找到 ${found.length} 個地點，花費 ${twd(usd, S().settings.usdTwd)}` : `沒有找到符合的地點，花費 ${twd(usd, S().settings.usdTwd)}`);
      done(found);
    } catch (e) {
      toast(describeError(e), 'err');
      done(null);
    }
  });
}
