import { useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { sleep, verifyLocation } from './geo';
import { findGallery, findPhoto } from './photos';

/** 背景逐一核對 AI 估計的座標（Nominatim 限制每秒 1 次） */
export function useGeoVerifier() {
  const pending = useStore((s) => s.spots.filter((x) => x.geo === 'ai' && !x.geoChecked).map((x) => x.id).join(','));
  const running = useRef(false);
  useEffect(() => {
    if (!pending || running.current) return;
    running.current = true;
    (async () => {
      try {
        for (;;) {
          const { spots, updateSpot } = useStore.getState();
          const next = spots.find((x) => x.geo === 'ai' && !x.geoChecked);
          if (!next) break;
          try {
            const hit = await verifyLocation(next);
            updateSpot(next.id, hit ? { lat: hit.lat, lng: hit.lng, geo: 'verified', geoChecked: true } : { geoChecked: true });
          } catch {
            // 網路錯誤：這次先略過，下次開啟再試
            updateSpot(next.id, { geoChecked: true });
          }
          await sleep(1100);
        }
      } finally {
        running.current = false;
      }
    })();
  }, [pending]);
}

/** 背景逐一到維基百科找景點照片（找過的不再找；網路錯誤這次開啟就不再試） */
export function usePhotoFetcher() {
  const on = useStore((s) => s.settings.photos);
  const need = (x: { photo?: unknown; gallery?: unknown; status: string }) => (x.photo === undefined || x.gallery === undefined) && x.status !== 'skip';
  const pending = useStore((s) => s.spots.filter(need).map((x) => x.id).join(','));
  const running = useRef(false);
  const failed = useRef(new Set<string>());
  useEffect(() => {
    if (!on || !pending || running.current) return;
    running.current = true;
    (async () => {
      try {
        for (;;) {
          const { spots, updateSpot, settings } = useStore.getState();
          if (!settings.photos) break;
          // 先找還沒分類的（分類卡片馬上要用），再找其他的
          const todo = spots.filter((x) => need(x) && !failed.current.has(x.id));
          const next = todo.find((x) => x.status === 'unsorted') ?? todo[0];
          if (!next) break;
          try {
            const photo = next.photo === undefined ? await findPhoto(next) : next.photo;
            if (next.photo === undefined) updateSpot(next.id, { photo });
            updateSpot(next.id, { gallery: await findGallery({ ...next, photo }) });
          } catch {
            failed.current.add(next.id);
          }
          await sleep(300);
        }
      } finally {
        running.current = false;
      }
    })();
  }, [on, pending]);
}

export function useHashRoute<T extends string>(routes: readonly T[], fallback: T) {
  const read = () => {
    const h = location.hash.slice(1) as T;
    return routes.includes(h) ? h : fallback;
  };
  const [route, setRoute] = useState<T>(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  });
  const go = (r: T) => {
    if (location.hash.slice(1) !== r) location.hash = r;
    setRoute(r);
  };
  return [route, go] as const;
}

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const t = useRef<number>(0);
  const show = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setMsg({ text, kind });
    clearTimeout(t.current);
    t.current = window.setTimeout(() => setMsg(null), kind === 'err' ? 7000 : 3500);
  };
  return [msg, show, () => setMsg(null)] as const;
}
