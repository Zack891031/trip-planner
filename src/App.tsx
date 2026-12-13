import { useState } from 'react';
import { CalendarDays, GalleryHorizontalEnd, ListTree, Map as MapIcon, Newspaper, Settings2, Upload } from 'lucide-react';
import { useStore } from './store';
import { useGeoVerifier, useHashRoute, usePhotoFetcher, useToast } from './hooks';
import { Articles } from './views/Articles';
import { Triage } from './views/Triage';
import { List } from './views/List';
import { Settings } from './views/Settings';
import { Itinerary } from './views/Itinerary';
import { dayColor } from './plan/colors';
import { segments } from './plan/lodging';
import { MapView } from './components/MapView';
import { ExportSheet } from './components/ExportSheet';
import { STATUS_LABEL, type Status } from './types';
import { findUrl } from './reader';
import { twd } from './cost';

/** Android 分享到這個 App 時，連結會放在網址參數 url 或 text 裡 */
function readShared() {
  const q = new URLSearchParams(location.search);
  const url = findUrl(q.get('url')) ?? findUrl(q.get('text')) ?? findUrl(q.get('title'));
  if (q.size) history.replaceState(null, '', location.pathname + (url ? '#articles' : location.hash));
  return url;
}

const ROUTES = ['articles', 'triage', 'list', 'plan', 'map', 'settings'] as const;
type Route = (typeof ROUTES)[number];
const TABS: Record<Route, [string, typeof MapIcon]> = {
  articles: ['文章', Newspaper],
  triage: ['分類', GalleryHorizontalEnd],
  list: ['清單', ListTree],
  plan: ['行程', CalendarDays],
  map: ['地圖', MapIcon],
  settings: ['設定', Settings2],
};

export default function App() {
  useGeoVerifier();
  usePhotoFetcher();
  // 先讀分享參數（會把網址改成 #articles），再決定目前頁面
  const [shared, setShared] = useState<string | null>(readShared);
  const [route, go] = useHashRoute(ROUTES, 'articles');
  const [toastMsg, toast, closeToast] = useToast();
  const { spots, trip, setStatus, usage, settings, plan, stays } = useStore();
  // 地圖：依分類，或依行程天數（-1 = 全部天）
  const [mapMode, setMapMode] = useState<'status' | 'days'>('status');
  const [mapDay, setMapDay] = useState(-1);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [mapFilter, setMapFilter] = useState<Record<Status, boolean>>({ must: true, maybe: true, unsorted: true, skip: false });

  const unsorted = spots.filter((s) => s.status === 'unsorted').length;
  const counts = (['must', 'maybe', 'unsorted'] as Status[]).map((s) => [s, spots.filter((x) => x.status === s).length] as const);
  const spent = usage.reduce((t, u) => t + u.usd, 0);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <div className="brand-row">
            <h1>{trip.name}</h1>
            {spent > 0 && (
              <a className="fare-chip" href="#settings" onClick={() => go('settings')} aria-label={`AI 累計花費 ${twd(spent, settings.usdTwd)}`}>
                AI {twd(spent, settings.usdTwd)}
              </a>
            )}
          </div>
          <p className="brand-meta">
            <span>
              {trip.startDate ? `${trip.startDate} 出發，` : ''}
              {trip.days} 天
            </span>
            {counts.map(([s, n]) =>
              n ? (
                <span key={s} className="count-dot">
                  <i className={`dot s-${s}`} />
                  {STATUS_LABEL[s]} {n}
                </span>
              ) : null,
            )}
          </p>
        </div>
        {/* 路線色帶：必去、可去、未分類各佔多少 */}
        {spots.length > 0 && (
          <div className="route-band" aria-hidden>
            {(['must', 'maybe', 'unsorted', 'skip'] as Status[]).map((s) => {
              const n = spots.filter((x) => x.status === s).length;
              return n ? <i key={s} className={`s-${s}`} style={{ flexGrow: n }} /> : null;
            })}
          </div>
        )}
        <nav className="tabs" aria-label="主要頁面">
          {ROUTES.map((r) => {
            const [label, Icon] = TABS[r];
            return (
              <a key={r} href={`#${r}`} aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>
                <Icon aria-hidden />
                <span>{label}</span>
                {r === 'triage' && unsorted > 0 && <i className="badge">{unsorted}</i>}
              </a>
            );
          })}
        </nav>
      </header>

      <main>
        {route === 'articles' && (
          <Articles toast={toast} goTriage={() => go('triage')} shared={shared} clearShared={() => setShared(null)} />
        )}
        {route === 'triage' && <Triage goList={() => go('list')} goArticles={() => go('articles')} />}
        {route === 'list' && (
          <List
            toast={toast}
            showOnMap={(id) => {
              setFocusId(id);
              const s = spots.find((x) => x.id === id);
              if (s && !mapFilter[s.status]) setMapFilter({ ...mapFilter, [s.status]: true });
              go('map');
            }}
          />
        )}
        {route === 'map' && (
          <section className="view mapview">
            {plan && (
              <div className="modes map-modes" role="tablist">
                <button role="tab" aria-selected={mapMode === 'status'} onClick={() => setMapMode('status')}>
                  依分類
                </button>
                <button role="tab" aria-selected={mapMode === 'days'} onClick={() => setMapMode('days')}>
                  依行程天數
                </button>
              </div>
            )}
            {mapMode === 'days' && plan ? (
              <div className="chips" role="group" aria-label="顯示哪一天">
                <button className="chip" aria-pressed={mapDay === -1} onClick={() => setMapDay(-1)}>
                  全部
                </button>
                {Array.from({ length: trip.days }, (_, d) => (
                  <button key={d} className="chip" aria-pressed={mapDay === -1 || mapDay === d} onClick={() => setMapDay(d)}>
                    <i className="dot" style={{ background: dayColor(d) }} />第 {d + 1} 天
                  </button>
                ))}
              </div>
            ) : (
            <div className="map-bar">
              <div className="chips" role="group" aria-label="顯示哪些景點">
                {(['must', 'maybe', 'unsorted', 'skip'] as Status[]).map((s) => (
                  <button key={s} className="chip" aria-pressed={mapFilter[s]} onClick={() => setMapFilter({ ...mapFilter, [s]: !mapFilter[s] })}>
                    <i className={`dot s-${s}`} />
                    {STATUS_LABEL[s]}
                    <b>{spots.filter((x) => x.status === s).length}</b>
                  </button>
                ))}
              </div>
              <button disabled={!spots.length} onClick={() => setExporting(true)}>
                <Upload aria-hidden />
                匯出到 Google 地圖
              </button>
            </div>
            )}
            {mapMode === 'days' && plan ? (
              <MapView
                spots={spots}
                onStatus={setStatus}
                days={Array.from({ length: trip.days }, (_, d) => (mapDay === -1 || mapDay === d ? (plan.days[d] ?? []) : null))}
                stays={segments(stays.slice(0, Math.max(0, trip.days - 1)))
                  .filter((g) => g.stay && (mapDay === -1 || (mapDay >= g.from && mapDay <= g.to + 1)))
                  .map((g) => ({ stay: g.stay!, label: g.from === g.to ? `第 ${g.from + 1} 晚` : `第 ${g.from + 1}～${g.to + 1} 晚` }))}
                fitKey={`day${mapDay}`}
              />
            ) : (
              <MapView spots={spots.filter((s) => mapFilter[s.status])} onStatus={setStatus} focusId={focusId} fitKey="status" />
            )}
            {exporting && <ExportSheet onClose={() => setExporting(false)} toast={toast} />}
          </section>
        )}
        {route === 'plan' && (
          <Itinerary
            toast={toast}
            showDayOnMap={(d) => {
              setMapMode('days');
              setMapDay(d);
              go('map');
            }}
          />
        )}
        {route === 'settings' && <Settings toast={toast} />}
      </main>

      {toastMsg && (
        <div className={`toast ${toastMsg.kind}`} role="status" onClick={closeToast}>
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}
