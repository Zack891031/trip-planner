import type { Spot, Status } from './types';
import { STATUS_LABEL } from './types';
import { distanceKm } from './geo';

/**
 * Google 地圖網址（Maps URLs）：不需要金鑰、不收費。
 * 在手機上點開會直接跳到 Google 地圖 App。
 */
type Place = Pick<Spot, 'nameJa' | 'city' | 'lat' | 'lng'>;

const q = (s: Place) => encodeURIComponent(`${s.nameJa} ${s.city}`);

export function gmPlace(s: Place) {
  return `https://www.google.com/maps/search/?api=1&query=${q(s)}`;
}

export type TravelMode = 'transit' | 'walking' | 'driving';

/** 從「目前位置」導航到這個景點 */
export function gmNavigate(s: Place, mode: TravelMode = 'transit') {
  return `https://www.google.com/maps/dir/?api=1&destination=${q(s)}&travelmode=${mode}`;
}

/** 從「目前位置」導航到一個地名（住宿區域、機場） */
export function gmNavigateTo(query: string, mode: TravelMode = 'transit') {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}&travelmode=${mode}`;
}

/** Google 地圖一條路線最多 10 個點（起點 + 8 個中途點 + 終點） */
export const MAX_ROUTE_STOPS = 10;

/**
 * 串連多個景點的路線。Google 地圖的大眾運輸模式不支援中途點，所以多點路線只能用步行或開車。
 */
export function gmRoute(stops: Place[], mode: 'walking' | 'driving' = 'walking') {
  const list = stops.slice(0, MAX_ROUTE_STOPS);
  const [first, ...rest] = list;
  const last = rest.pop();
  if (!first) return '';
  if (!last) return gmPlace(first);
  const wp = rest.map((s) => `${s.nameJa} ${s.city}`).join('|');
  return (
    `https://www.google.com/maps/dir/?api=1&origin=${q(first)}&destination=${q(last)}&travelmode=${mode}` +
    (wp ? `&waypoints=${encodeURIComponent(wp)}` : '')
  );
}

/** 用「最近的下一站」排出一條不繞路的順序（之後的每日行程會用更完整的演算法） */
export function orderByNearest<T extends Place>(spots: T[]): T[] {
  if (spots.length < 3) return spots;
  // 從最邊緣的點出發：離中心最遠的那個
  const c = { lat: avg(spots.map((s) => s.lat)), lng: avg(spots.map((s) => s.lng)) };
  const rest = [...spots];
  rest.sort((a, b) => distanceKm(b, c) - distanceKm(a, c));
  const out = [rest.shift()!];
  while (rest.length) {
    const cur = out[out.length - 1];
    let bi = 0;
    for (let i = 1; i < rest.length; i++) if (distanceKm(cur, rest[i]) < distanceKm(cur, rest[bi])) bi = i;
    out.push(rest.splice(bi, 1)[0]);
  }
  return out;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

const xml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

// KML 的顏色是 aabbggrr
const KML_COLOR: Record<Status, string> = { must: 'ff2a46e1', maybe: 'ff17a5e7', unsorted: 'ffcf7f1c', skip: 'ffa8a09a' };

/** 產生 KML 檔，可匯入 Google 我的地圖（My Maps），每個分類一個資料夾 */
export function toKml(title: string, spots: Spot[], statuses: Status[]) {
  const folders = statuses
    .map((st) => {
      const list = spots.filter((s) => s.status === st);
      if (!list.length) return '';
      const marks = list
        .map((s) => {
          const desc = [
            s.summary,
            s.reservation && `預約：${s.reservation}`,
            s.closedDays && `公休：${s.closedDays}`,
            s.bestTime && `建議：${s.bestTime}`,
            `${s.nameJa}（${s.city}${s.area}）`,
          ]
            .filter(Boolean)
            .join('\n');
          return `      <Placemark>
        <name>${xml(s.nameZh)}</name>
        <description>${xml(desc)}</description>
        <styleUrl>#${st}</styleUrl>
        <Point><coordinates>${s.lng},${s.lat},0</coordinates></Point>
      </Placemark>`;
        })
        .join('\n');
      return `    <Folder>
      <name>${STATUS_LABEL[st]}</name>
${marks}
    </Folder>`;
    })
    .join('\n');
  const styles = statuses
    .map((st) => `    <Style id="${st}"><IconStyle><color>${KML_COLOR[st]}</color></IconStyle></Style>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${xml(title)}</name>
${styles}
${folders}
  </Document>
</kml>
`;
}

/** 手機上用系統分享面板存檔（可存到「檔案」或 Google 雲端硬碟），電腦上直接下載 */
export async function saveFile(name: string, content: string, type: string) {
  const file = new File([content], name, { type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return 'downloaded';
}

/** 兩個景點之間的導航（大眾運輸可以用，因為只有起點和終點） */
export function gmLeg(from: Place, to: Place, mode: TravelMode) {
  return `https://www.google.com/maps/dir/?api=1&origin=${q(from)}&destination=${q(to)}&travelmode=${mode}`;
}
