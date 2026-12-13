import type { Spot } from './types';

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function normalizeName(s: string) {
  return s.replace(/[\s「」『』（）()・･\-ー〜~　]/g, '').toLowerCase();
}

export function googleMapsUrl(s: Pick<Spot, 'nameJa' | 'city' | 'lat' | 'lng'>) {
  const q = encodeURIComponent(`${s.nameJa} ${s.city}`);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

interface NominatimHit {
  lat: string;
  lon: string;
  display_name: string;
}

/**
 * 用 OpenStreetMap Nominatim 核對 AI 給的座標。
 * 找到離 AI 估計點 15 km 內、最近的結果就採用；找不到就維持 AI 估計值。
 * Nominatim 的使用規範是每秒最多 1 次，呼叫端要排隊。
 */
export async function verifyLocation(s: Pick<Spot, 'nameJa' | 'city' | 'lat' | 'lng'>) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', s.nameJa);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('countrycodes', 'jp');
  url.searchParams.set('accept-language', 'ja');
  url.searchParams.set('limit', '5');
  const res = await fetch(url);
  if (!res.ok) return null;
  const hits = (await res.json()) as NominatimHit[];
  let best: { lat: number; lng: number; d: number } | null = null;
  for (const h of hits) {
    const p = { lat: Number(h.lat), lng: Number(h.lon) };
    const d = distanceKm(p, s);
    if (d < 15 && (!best || d < best.d)) best = { ...p, d };
  }
  return best;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
