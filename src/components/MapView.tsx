import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Spot, Status } from '../types';
import { STATUS_LABEL } from '../types';
import { gmNavigate, gmPlace } from '../maps';

export const STATUS_COLOR: Record<Status, string> = {
  must: '#e1462a',
  maybe: '#e0a01a',
  unsorted: '#1c7fcf',
  skip: '#9aa0a8',
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function MapView({
  spots,
  onStatus,
  focusId,
}: {
  spots: Spot[];
  onStatus: (id: string, s: Status) => void;
  focusId?: string | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.CircleMarker>());
  const fitted = useRef(false);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView([35.0, 135.75], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // 在彈出視窗中點狀態按鈕
    el.current.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-spot]');
      if (b) onStatusRef.current(b.dataset.spot!, b.dataset.status as Status);
    });
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    markers.current.clear();
    // 必去畫在最上層，避免被其他點蓋住
    const z: Record<Status, number> = { skip: 0, unsorted: 1, maybe: 2, must: 3 };
    for (const s of [...spots].sort((a, b) => z[a.status] - z[b.status])) {
      const mk = L.circleMarker([s.lat, s.lng], {
        radius: s.status === 'must' ? 10 : 8,
        color: '#fff',
        weight: 2,
        fillColor: STATUS_COLOR[s.status],
        fillOpacity: s.status === 'skip' ? 0.5 : 0.95,
      });
      const btns = (['must', 'maybe', 'skip'] as Status[])
        .map(
          (st) =>
            `<button data-spot="${s.id}" data-status="${st}" class="pop-btn${s.status === st ? ' on' : ''}" style="--c:${STATUS_COLOR[st]}">${STATUS_LABEL[st]}</button>`,
        )
        .join('');
      mk.bindPopup(
        `<div class="pop"><b>${esc(s.nameZh)}</b><div class="pop-sub">${esc(s.nameJa)} · ${esc(s.area)}</div>
        <p>${esc(s.summary)}</p>
        ${s.geo === 'ai' ? '<div class="pop-warn">位置為 AI 估計，出發前請在 Google 地圖確認</div>' : ''}
        <div class="pop-row">${btns}</div>
        <div class="pop-links"><a href="${gmPlace(s)}" target="_blank" rel="noopener">Google 地圖</a><a href="${gmNavigate(s)}" target="_blank" rel="noopener">搭車導航</a></div></div>`,
      );
      mk.bindTooltip(esc(s.nameZh), { direction: 'top', offset: [0, -8] });
      mk.addTo(g);
      markers.current.set(s.id, mk);
    }
    if (!fitted.current && spots.length) {
      m.fitBounds(L.latLngBounds(spots.map((s) => [s.lat, s.lng])), { padding: [30, 30], maxZoom: 14 });
      fitted.current = true;
    }
  }, [spots]);

  useEffect(() => {
    if (!focusId) return;
    const mk = markers.current.get(focusId);
    if (mk && map.current) {
      map.current.setView(mk.getLatLng(), 15);
      mk.openPopup();
    }
  }, [focusId, spots]);

  return <div ref={el} className="map" />;
}
