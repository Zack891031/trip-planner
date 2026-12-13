import { useState } from 'react';
import { useStore } from './store';
import { useGeoVerifier, useHashRoute, useToast } from './hooks';
import { Articles } from './views/Articles';
import { Triage } from './views/Triage';
import { List } from './views/List';
import { Settings } from './views/Settings';
import { MapView, STATUS_COLOR } from './components/MapView';
import { STATUS_LABEL, type Status } from './types';
import { findUrl } from './reader';

/** Android 分享到這個 App 時，連結會放在網址參數 url 或 text 裡 */
function readShared() {
  const q = new URLSearchParams(location.search);
  const url = findUrl(q.get('url')) ?? findUrl(q.get('text')) ?? findUrl(q.get('title'));
  if (q.size) history.replaceState(null, '', location.pathname + (url ? '#articles' : location.hash));
  return url;
}

const ROUTES = ['articles', 'triage', 'list', 'map', 'settings'] as const;
type Route = (typeof ROUTES)[number];
const TAB_LABEL: Record<Route, string> = { articles: '文章', triage: '分類', list: '清單', map: '地圖', settings: '設定' };

const ICONS: Record<Route, string> = {
  articles: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  triage: 'M7 5h10a2 2 0 0 1 2 2v12H5V7a2 2 0 0 1 2-2zM3 9v8M21 9v8',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .2-1.3-1.5.3-2.2-3-1-1 2h-2l-1-2-3 1 .3 2.2L6.9 8.2 5 8 4 11l2 1v0l-2 1 1 3 1.9-.2 1.3 1.5-.3 2.2 3 1 1-2h2l1 2 3-1-.3-2.2 1.3-1.5 2 .2 1-3z',
};

export default function App() {
  useGeoVerifier();
  // 先讀分享參數（會把網址改成 #articles），再決定目前頁面
  const [shared, setShared] = useState<string | null>(readShared);
  const [route, go] = useHashRoute(ROUTES, 'articles');
  const [toastMsg, toast, closeToast] = useToast();
  const { spots, trip, setStatus } = useStore();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [mapFilter, setMapFilter] = useState<Record<Status, boolean>>({ must: true, maybe: true, unsorted: true, skip: false });

  const unsorted = spots.filter((s) => s.status === 'unsorted').length;
  const counts = (['must', 'maybe', 'unsorted'] as Status[]).map((s) => [s, spots.filter((x) => x.status === s).length] as const);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>{trip.name}</h1>
          <p>
            {trip.startDate ? `${trip.startDate} 出發 · ` : ''}
            {trip.days} 天
            {counts.map(([s, n]) =>
              n ? (
                <span key={s} className={`pill p-${s}`}>
                  {STATUS_LABEL[s]} {n}
                </span>
              ) : null,
            )}
          </p>
        </div>
        <nav className="tabs">
          {ROUTES.map((r) => (
            <a key={r} href={`#${r}`} aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={ICONS[r]} />
              </svg>
              <span>{TAB_LABEL[r]}</span>
              {r === 'triage' && unsorted > 0 && <i className="badge">{unsorted}</i>}
            </a>
          ))}
        </nav>
      </header>

      <main>
        {route === 'articles' && (
          <Articles toast={toast} goTriage={() => go('triage')} shared={shared} clearShared={() => setShared(null)} />
        )}
        {route === 'triage' && <Triage goList={() => go('list')} />}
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
            <div className="chips legend">
              {(['must', 'maybe', 'unsorted', 'skip'] as Status[]).map((s) => (
                <button
                  key={s}
                  className="chip"
                  aria-pressed={mapFilter[s]}
                  style={{ '--c': STATUS_COLOR[s] } as React.CSSProperties}
                  onClick={() => setMapFilter({ ...mapFilter, [s]: !mapFilter[s] })}
                >
                  <i />
                  {STATUS_LABEL[s]} {spots.filter((x) => x.status === s).length}
                </button>
              ))}
            </div>
            <MapView spots={spots.filter((s) => mapFilter[s.status])} onStatus={setStatus} focusId={focusId} />
          </section>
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
