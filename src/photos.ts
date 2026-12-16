import type { Spot } from './types';
import { distanceKm } from './geo';

export interface Photo {
  /** 縮圖網址（upload.wikimedia.org） */
  src: string;
  /** 照片來源的維基百科頁面，用來標示出處 */
  page: string;
  /** 作者和授權（精選照片才有） */
  credit?: string;
  /** 裁切時要對準的位置（CSS object-position） */
  pos?: string;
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

interface CommonsPage {
  title: string;
  imageinfo?: { thumburl?: string; thumbwidth?: number; thumbheight?: number; descriptionurl?: string; mime?: string }[];
}

/** 景點越大，找照片的範圍越大（餐廳、小店只找很近的，避免拍到隔壁） */
const RADIUS: Record<string, number> = { 自然: 500, 體驗: 500, 景點: 400, 寺社: 350, 夜景: 300, 購物: 250, 其他: 200, 美食: 120, 咖啡甜點: 100 };

/**
 * 更多照片：維基共享資源上在景點附近拍的照片（用座標找），排除地圖、標誌、示意圖。
 * 主要照片（維基百科條目的代表圖）放第一張。
 */
export async function findGallery(s: Spot): Promise<Photo[]> {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'geosearch',
    ggscoord: `${s.lat}|${s.lng}`,
    ggsradius: String(RADIUS[s.category] ?? 250),
    ggslimit: '30',
    ggsnamespace: '6',
    prop: 'imageinfo',
    iiprop: 'url|mime',
    iiurlwidth: '960',
  });
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?${q}`);
  if (!r.ok) throw new Error(`commons ${r.status}`);
  const pages: CommonsPage[] = (await r.json()).query?.pages ?? [];
  const skip = /map|plan|logo|sign|diagram|chart|flag|地図|案内|位置|路線|看板|\.svg|\.pdf|\.tif/i;
  const out: Photo[] = s.photo ? [s.photo] : [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii?.thumburl || ii.mime !== 'image/jpeg' || skip.test(p.title)) continue;
    // 太細長的（全景、直幅長圖）不好看
    const ratio = (ii.thumbwidth ?? 4) / (ii.thumbheight ?? 3);
    if (ratio < 0.6 || ratio > 2.2) continue;
    if (out.some((x) => x.src === ii.thumburl)) continue;
    out.push({ src: ii.thumburl, page: ii.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}` });
    if (out.length >= 8) break;
  }
  return out;
}
