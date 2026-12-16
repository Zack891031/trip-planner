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
