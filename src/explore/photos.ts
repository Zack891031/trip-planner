import { useEffect, useState } from 'react';
import { useStore } from '../store';
import type { Photo } from '../photos';

/**
 * 探索用的代表照片：日文維基百科條目的主圖（一次問一批條目）。
 * 找過的記在 localStorage，下次打開不用再抓；沒有照片的記成 null。
 */
const KEY = 'trip-explore-photos-v1';
let cache: Record<string, Photo | null> = {};
try {
  cache = JSON.parse(localStorage.getItem(KEY) ?? '{}');
} catch {
  cache = {};
}
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // 存不下就算了，下次重抓
  }
};
const inflight = new Map<string, Promise<void>>();

async function fetchBatch(titles: string[]) {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    prop: 'pageimages',
    piprop: 'thumbnail',
    pithumbsize: '720',
    redirects: '1',
    titles: titles.join('|'),
  });
  const r = await fetch(`https://ja.wikipedia.org/w/api.php?${q}`);
  if (!r.ok) throw new Error(`wikipedia ${r.status}`);
  const j = await r.json();
  // 要求的名稱 → 正規化 → 重新導向後的條目
  const hop = new Map<string, string>();
  for (const x of [...(j.query?.normalized ?? []), ...(j.query?.redirects ?? [])]) hop.set(x.from, x.to);
  const pages = new Map<string, { thumbnail?: { source: string } }>();
  for (const p of j.query?.pages ?? []) pages.set(p.title, p);
  for (const t of titles) {
    let cur = t;
    for (let i = 0; i < 3 && hop.has(cur); i++) cur = hop.get(cur)!;
    const src = pages.get(cur)?.thumbnail?.source;
    cache[t] = src
      ? {
          src,
          page: `https://ja.wikipedia.org/wiki/${encodeURIComponent(cur)}`,
        }
      : null;
  }
  save();
}

/** 回傳這些條目的照片（還在抓的是 undefined，沒有的是 null）；設定裡關掉照片就不抓 */
export function useWikiPhotos(titles: string[]): Record<string, Photo | null | undefined> {
  const on = useStore((s) => s.settings.photos);
  const [, bump] = useState(0);
  const key = titles.join('|');
  useEffect(() => {
    if (!on) return;
    const todo = [...new Set(titles)].filter((t) => !(t in cache) && !inflight.has(t));
    if (!todo.length) return;
    let alive = true;
    // 一次最多 50 個條目
    for (let i = 0; i < todo.length; i += 50) {
      const part = todo.slice(i, i + 50);
      const p = fetchBatch(part)
        .catch(() => {})
        .finally(() => {
          part.forEach((t) => inflight.delete(t));
          if (alive) bump((n) => n + 1);
        });
      part.forEach((t) => inflight.set(t, p));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);
  return on ? Object.fromEntries(titles.map((t) => [t, cache[t]])) : Object.fromEntries(titles.map((t) => [t, null]));
}

/**
 * 維基共享資源的「優質圖片」「精選圖片」：用英文名稱搜尋，只要橫式、可以標示作者的授權。
 * 在使用者的手機上找，找過的存起來；key 例如 s_kiyomizu。
 */
const CKEY = 'trip-explore-commons-v3';
let ccache: Record<string, Photo[]> = {};
try {
  ccache = JSON.parse(localStorage.getItem(CKEY) ?? '{}');
} catch {
  ccache = {};
}
const csave = () => {
  try {
    localStorage.setItem(CKEY, JSON.stringify(ccache));
  } catch {
    // 存不下就算了
  }
};
const cflight = new Map<string, Promise<void>>();
const BAD =
  /map|logo|sign|diagram|plan|karte|地図|看板|poster|ticket|panorama|\bbus\b|taxi|police|school|town ?office|station building|interchange|\bIC\b|バス|タクシー/i;

interface CommonsHit {
  title: string;
  index: number;
  imageinfo?: { thumburl?: string; width: number; height: number; descriptionurl: string; mime: string; extmetadata?: Record<string, { value: string }> }[];
}

async function commonsSearch(q: string): Promise<Photo[]> {
  const p = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: '12',
    gsrsearch: q,
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '500',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?${p}`);
  if (!r.ok) throw new Error(`commons ${r.status}`);
  const j = await r.json();
  // 維基忙線時會回錯誤訊息（不是空結果），這種不要記起來，下次再找
  if (j.error) throw new Error(j.error.code);
  const pages: CommonsHit[] = j.query?.pages ?? [];
  return pages
    .sort((a, b) => a.index - b.index)
    .flatMap((pg) => {
      const ii = pg.imageinfo?.[0];
      if (!ii?.thumburl || !/jpeg|png/.test(ii.mime) || BAD.test(pg.title)) return [];
      if (ii.width < ii.height * 1.2 || ii.width > ii.height * 2.4 || ii.width < 1200) return [];
      const lic = ii.extmetadata?.LicenseShortName?.value ?? '';
      if (!/^(CC BY(-SA)? [0-9.]+|CC0|Public domain)/i.test(lic)) return [];
      const by =
        (ii.extmetadata?.Artist?.value ?? '')
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40) || '未署名';
      return [{ src: ii.thumburl, page: ii.descriptionurl, credit: `${by}（${lic}）` }];
    });
}

/** 找照片的條件：英文名稱，景點和城市再加上座標和範圍（公里） */
export interface CommonsQuery {
  q: string;
  lat?: number;
  lng?: number;
  km?: number;
}

async function fetchCommons(key: string, { q, lat, lng, km }: CommonsQuery) {
  const cats = 'incategory:"Quality images|Featured pictures on Wikimedia Commons"';
  // 1. 用名稱找優質照片 2. 不夠的話，用名稱找一般照片（比較對題）
  // 3. 還是沒有，才找這個地點附近拍的優質照片（附近的照片可能拍到別的東西，所以放最後）
  let list = await commonsSearch(`${q} ${cats}`);
  const add = (more: Photo[]) => (list = [...list, ...more.filter((m) => !list.some((x) => x.page === m.page))]);
  if (list.length < 4) add(await commonsSearch(`"${q}"`));
  if (!list.length && lat !== undefined && lng !== undefined) add(await commonsSearch(`${cats} nearcoord:${km ?? 1}km,${lat},${lng}`));
  ccache[key] = list.slice(0, 6);
  csave();
}

/** 換大一點的縮圖（維基的標準尺寸） */
export const bigger = (p: Photo): Photo => ({ ...p, src: p.src.replace(/\/500px-/, '/960px-') });

/** 這些 key 的共享資源照片（還在找的是 undefined） */
export function useCommonsPhotos(items: [string, CommonsQuery][]): Record<string, Photo[] | undefined> {
  const on = useStore((s) => s.settings.photos);
  const [, bump] = useState(0);
  const sig = items.map(([k]) => k).join('|');
  useEffect(() => {
    if (!on) return;
    const todo = items.filter(([k]) => !(k in ccache) && !cflight.has(k));
    if (!todo.length) return;
    let alive = true;
    // 一次兩個，不要一下子對維基送太多請求
    (async () => {
      for (let i = 0; i < todo.length; i += 2) {
        await Promise.all(
          todo.slice(i, i + 2).map(([k, q]) => {
            const p = fetchCommons(k, q)
              .catch(() => {})
              .finally(() => cflight.delete(k));
            cflight.set(k, p);
            return p;
          }),
        );
        if (alive) bump((n) => n + 1);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, on]);
  return on ? Object.fromEntries(items.map(([k]) => [k, ccache[k]])) : {};
}
