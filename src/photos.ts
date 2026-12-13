import type { Spot } from './types';
import { distanceKm } from './geo';

export interface Photo {
  /** 縮圖網址（upload.wikimedia.org） */
  src: string;
  /** 照片來源的維基百科頁面，用來標示出處 */
  page: string;
}

interface WikiPage {
  title: string;
  thumbnail?: { source: string };
  coordinates?: { lat: number; lon: number }[];
}

/**
 * 到維基百科找景點照片：先找日文版（用日文名），再找中文版。
 * 頁面有座標時要在景點 5 公里內，避免同名的別處；沒有座標時標題要含景點名稱。
 */
async function search(lang: 'ja' | 'zh', name: string, s: Spot): Promise<Photo | null> {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'search',
    gsrsearch: name,
    gsrlimit: '3',
    prop: 'pageimages|coordinates',
    piprop: 'thumbnail',
    pithumbsize: '800',
    pilicense: 'any',
  });
  const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?${q}`);
  if (!r.ok) throw new Error(`wikipedia ${r.status}`);
  const pages: WikiPage[] = (await r.json()).query?.pages ?? [];
  const core = name.replace(/[\s・()（）]/g, '').slice(0, 4);
  for (const p of pages) {
    if (!p.thumbnail) continue;
    const c = p.coordinates?.[0];
    const near = c ? distanceKm(s, { lat: c.lat, lng: c.lon }) < 5 : p.title.replace(/\s/g, '').includes(core);
    if (near) return { src: p.thumbnail.source, page: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}` };
  }
  return null;
}

export async function findPhoto(s: Spot): Promise<Photo | null> {
  return (s.nameJa && (await search('ja', s.nameJa, s))) || (await search('zh', s.nameZh, s));
}
