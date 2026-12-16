import { useEffect } from 'react';
import { create } from 'zustand';
import { useStore } from './store';
import { useUI } from './ui';
import type { Photo } from './photos';
import type { Category, Spot } from './types';

/**
 * 「大家也去」：架在自己伺服器上時，把必去、可去的地點送上去，再拿回大家合併後的清單。
 * 只送地點本身和 AI 寫的介紹；文章原句、旅行日期、筆記、是誰收藏的都不會送。
 */

export interface SharedPlace {
  zh: string;
  ja: string;
  lat: number;
  lng: number;
  cat: Category;
  summary: string;
  hl: string[];
  tips: string[];
  /** 作者評價（AI 轉述過的，不是原句） */
  takes: string[];
  stay: number;
  ticket: string | null;
  hours: string | null;
  closed: string | null;
  best: string | null;
  reserve: string | null;
  photo: Photo | null;
  /** 幾個不同的人收藏 */
  count: number;
}

const api = (path: string) => new URL(`api/${path}`, document.baseURI);
const password = () => useStore.getState().settings.serverPassword ?? '';
export const canShare = () => useUI.getState().server && !!password();

/** 要分享的：必去、可去，示範資料不算 */
const collected = (spots: Spot[]) => spots.filter((s) => (s.status === 'must' || s.status === 'maybe') && s.source !== 'sample');

function toUpload(s: Spot) {
  return {
    zh: s.nameZh,
    ja: s.nameJa,
    lat: s.lat,
    lng: s.lng,
    cat: s.category,
    summary: s.summary,
    hl: s.highlights ?? [],
    tips: s.tips ?? [],
    // 只送 AI 轉述的評價（take），不送文章原句（quote）
    takes: s.mentions.map((m) => m.take).filter((t): t is string => !!t),
    stay: s.stayMinutes,
    ticket: s.ticket ?? null,
    hours: s.openHours ?? null,
    closed: s.closedDays ?? null,
    best: s.bestTime ?? null,
    reserve: s.reservation ?? null,
    photo: s.photo ? { src: s.photo.src, page: s.photo.page, credit: s.photo.credit } : null,
  };
}

const SENT_KEY = 'trip-shared-sent';

async function upload(list: ReturnType<typeof toUpload>[]) {
  const body = JSON.stringify({ places: list });
  // 換了密碼（換人）也要重送
  const sent = password() + '\n' + body;
  if (localStorage.getItem(SENT_KEY) === sent) return;
  const r = await fetch(api('places'), {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-trip-password': password() },
    body,
  });
  if (r.ok) localStorage.setItem(SENT_KEY, sent);
}

/** 放在 App 最上層：收藏改了就（等幾秒）同步上去；關掉分享就把自己的清單清空 */
export function useShareSync() {
  const spots = useStore((s) => s.spots);
  const share = useStore((s) => s.settings.share !== false);
  const pw = useStore((s) => s.settings.serverPassword);
  const server = useUI((s) => s.server);
  useEffect(() => {
    if (!server || !pw) return;
    const list = share ? collected(spots).map(toUpload) : [];
    const t = setTimeout(() => upload(list).catch(() => {}), 4000);
    return () => clearTimeout(t);
  }, [spots, share, pw, server]);
}

// ── 大家收藏的（合併後） ─────────────────────
const CACHE_KEY = 'trip-shared-places';
const cached = (): SharedPlace[] => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]');
  } catch {
    return [];
  }
};

export const useShared = create<{ places: SharedPlace[]; at: number }>()(() => ({ places: cached(), at: 0 }));

/** 探索打開時拿一次（10 分鐘內不重拿）；離線就用上次的 */
export async function refreshShared(force = false) {
  if (!canShare()) return;
  if (!force && Date.now() - useShared.getState().at < 10 * 60_000) return;
  useShared.setState({ at: Date.now() });
  try {
    const r = await fetch(api('places'), { headers: { 'x-trip-password': password() }, cache: 'no-store' });
    if (!r.ok) return;
    const j = (await r.json()) as { places?: SharedPlace[] };
    const places = Array.isArray(j.places) ? j.places : [];
    localStorage.setItem(CACHE_KEY, JSON.stringify(places));
    useShared.setState({ places });
  } catch {
    // 離線：用上次的
  }
}

/** 大家收藏的地點 → 自己清單的景點格式（收藏時用） */
export function sharedToSpot(p: SharedPlace, city: string): Omit<Spot, 'id' | 'createdAt' | 'status'> {
  return {
    nameZh: p.zh,
    nameJa: p.ja,
    city,
    area: city,
    category: p.cat,
    summary: p.summary,
    highlights: p.hl,
    tips: p.tips,
    ticket: p.ticket,
    stayMinutes: p.stay,
    reservation: p.reserve,
    closedDays: p.closed,
    bestTime: p.best,
    openHours: p.hours,
    lat: p.lat,
    lng: p.lng,
    geo: 'ai',
    mentions: p.takes.map((take) => ({ articleId: 'shared', quote: '', take })),
    source: 'search',
    photo: p.photo ?? undefined,
  };
}
