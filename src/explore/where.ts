import { REGIONS, type ExCity, type ExRegion, type ExSpot, type Icon } from './data';
import { distanceKm } from '../geo';
import type { Category, Spot } from '../types';

/**
 * 不是內建的景點（自己收藏的、大家收藏的、搜尋到的）屬於探索的哪個城市：
 * 離城市中心 20 公里內，或離這個城市某個內建景點 12 公里內，取最近的。
 */
const POINTS: { lat: number; lng: number; city: ExCity; region: ExRegion; reach: number }[] = REGIONS.flatMap((region) =>
  region.cities.flatMap((city) => [
    { lat: city.lat, lng: city.lng, city, region, reach: 20 },
    ...city.spots.map((sp) => ({ lat: sp.lat, lng: sp.lng, city, region, reach: 12 })),
  ]),
);

export function cityOf(p: { lat: number; lng: number }): { city: ExCity; region: ExRegion } | null {
  let best: (typeof POINTS)[number] | null = null;
  let bestD = Infinity;
  for (const q of POINTS) {
    const d = distanceKm(p, q);
    if (d <= q.reach && d < bestD) {
      best = q;
      bestD = d;
    }
  }
  return best && { city: best.city, region: best.region };
}

const ICON: Record<Category, Icon> = {
  景點: 'tower',
  寺社: 'torii',
  自然: 'mountain',
  購物: 'lantern',
  美食: 'bowl',
  咖啡甜點: 'bowl',
  體驗: 'star',
  夜景: 'moon',
  其他: 'star',
};
export const iconOf = (c: Category): Icon => ICON[c] ?? 'star';

/** 第一句話當列表上的一句介紹 */
const firstLine = (s: string) => (s.split(/(?<=[。！？])/)[0] ?? s).slice(0, 40);

/** 自己清單裡的景點 → 探索的景點介紹格式 */
export function spotToEx(s: Spot): ExSpot {
  return {
    id: `my-${s.id}`,
    zh: s.nameZh,
    ja: s.nameJa,
    lat: s.lat,
    lng: s.lng,
    cat: s.category,
    icon: iconOf(s.category),
    stay: s.stayMinutes,
    line: firstLine(s.summary),
    summary: s.summary,
    hl: s.highlights ?? [],
    tips: s.tips,
    ticket: s.ticket ?? undefined,
    hours: s.openHours ?? undefined,
    closed: s.closedDays ?? undefined,
    best: s.bestTime ?? undefined,
    reserve: s.reservation ?? undefined,
  };
}
