import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CalendarDays, Compass, GalleryHorizontalEnd, MapPin, Navigation, Pencil, Settings2 } from 'lucide-react';
import { useStore } from './store';
import { useGeoVerifier, useHashRoute, usePhotoFetcher } from './hooks';
import { usePlanSync } from './planSync';
import { closeToast, openTrip, toast, useUI, type Route } from './ui';
import { Collect } from './views/Collect';
import { Spots } from './views/Spots';
import { Settings } from './views/Settings';
import { Itinerary } from './views/Itinerary';
import { Today } from './views/Today';
import { tripDayIndex } from './plan/today';
import { loadRail } from './plan/rail';
import { detectServer } from './server';
import { useShareSync } from './shared';
import { TripSheet } from './components/TripSheet';
import { KeySheet } from './components/KeySheet';
import { InstallSheet } from './components/InstallSheet';
import { Tour } from './components/Tour';
import { STATUS_LABEL, type Status } from './types';
import { findUrl } from './reader';
import { importLink } from './importer';
import { twd } from './cost';
import { dateLabel, dayInfos } from './plan/time';

/** Android 分享到這個 App 時，連結會放在網址參數 url 或 text 裡 */
function readShared() {
  const q = new URLSearchParams(location.search);
  const url = findUrl(q.get('url')) ?? findUrl(q.get('text')) ?? findUrl(q.get('title'));
  if (q.size) history.replaceState(null, '', location.pathname + (url ? '#collect' : location.hash));
  return url;
}

/** 舊版的頁面網址（書籤、分享）對到新的三個分頁 */
const LEGACY: Record<string, Route> = { articles: 'collect', triage: 'collect', list: 'spots', map: 'spots' };
function migrateHash(): 'list' | 'map' {
  const h = location.hash.slice(1);
  if (LEGACY[h]) history.replaceState(null, '', `${location.pathname}#${LEGACY[h]}`);
  return h === 'map' ? 'map' : 'list';
}

// 探索地圖（含地圖輪廓和內建景點）比較大，點進去才載入
const Explore = lazy(() => import('./views/Explore'));

const onTrip = () => {
  const { plan, trip } = useStore.getState();
  return !!plan && tripDayIndex(trip) !== null;
};

/** 第一次打開、還沒有任何景點：從探索開始 */
const firstRoute = (): Route => (onTrip() ? 'today' : useStore.getState().spots.length ? 'collect' : 'explore');

const ROUTES = ['today', 'explore', 'collect', 'spots', 'plan', 'settings'] as const;
const TABS: [Route, string, typeof MapPin][] = [
  ['today', '今天', Navigation],
  ['explore', '探索', Compass],
  ['collect', '收集', GalleryHorizontalEnd],
  ['spots', '景點', MapPin],
  ['plan', '行程', CalendarDays],
];

export default function App() {
  useGeoVerifier();
  usePhotoFetcher();
  usePlanSync();
  const [spotsView] = useState(migrateHash);
  // 先讀分享參數（會把網址改成 #collect），再決定目前頁面
  const [shared] = useState<string | null>(readShared);
  // 旅行期間打開 App：直接到「今天」
  const [route, go] = useHashRoute(ROUTES, firstRoute());
  const { spots, trip, usage, settings, plan } = useStore();
  const planChanges = useStore((s) => s.plan?.changes?.length ?? 0);
  const { toast: toastMsg, keyOpen, tripSheet, installOpen, tourStep } = useUI();
  // 鐵路網在背景載入；載入後整個畫面重算一次交通時間（rail 變了，App 和底下的畫面都會重新算）
  useUI((s) => s.rail);
  // 架在自己伺服器上：必去、可去的地點分享給一起用的人（設定裡可以關）
  useShareSync();
  useEffect(() => {
    loadRail().then((ok) => ok && useUI.setState((s) => ({ rail: s.rail + 1 })));
    detectServer();
  }, []);

  // 第一次打開：先建立這趟旅行（在探索頁就先逛，收藏第一個景點時再問）
  useEffect(() => {
    if (!useStore.getState().trip.setup && !shared && location.hash.slice(1) !== 'explore' && firstRoute() !== 'explore') openTrip('setup');
  }, [shared]);

  // 從其他 App 分享進來的連結：直接開始整理（沒有金鑰會先請你輸入）
  const handled = useRef(false);
  useEffect(() => {
    if (!shared || handled.current) return;
    handled.current = true;
    if (!importLink(shared)) toast('這個網站要登入才看得到，請改用「傳截圖」', 'err');
  }, [shared]);

  // 換頁時回到頂端；舊網址（例如 #triage）換成新的分頁
  useEffect(() => {
    scrollTo({ top: 0 });
  }, [route]);
  useEffect(() => {
    const on = () => {
      const h = location.hash.slice(1);
      if (LEGACY[h]) location.replace(`#${LEGACY[h]}`);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  const unsorted = spots.filter((s) => s.status === 'unsorted').length;
  const counts = (['must', 'maybe', 'unsorted'] as Status[]).map((s) => [s, spots.filter((x) => x.status === s).length] as const);
  const spent = usage.reduce((t, u) => t + u.usd, 0);
  const first = dayInfos(trip)[0]?.date;
  const showToday = route === 'today' || (!!plan && tripDayIndex(trip) !== null);

  return (
    <div className={`app${route === 'explore' ? ' on-explore' : ''}`}>
      <header className="top">
        <div className="brand">
          <div className="brand-row">
            <h1>{trip.name}</h1>
            <div className="top-tools">
              {spent > 0 && (
                <a className="fare-chip" href="#settings" onClick={() => go('settings')} aria-label={`AI 累計花費 ${twd(spent, settings.usdTwd)}`}>
                  AI {twd(spent, settings.usdTwd)}
                </a>
              )}
              <a className="gear" href="#settings" aria-label="設定" aria-current={route === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
                <Settings2 aria-hidden />
              </a>
            </div>
          </div>
          <p className="brand-meta">
            <button className="trip-chip" onClick={() => openTrip()}>
              {first ? `${dateLabel(first)}出發，` : ''}
              {trip.daysTbd ? '天數未定' : `${trip.days} 天`}
              <Pencil aria-hidden />
            </button>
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
        {/* 路線色帶：必去、可去、未分類、不去各佔多少 */}
        {spots.length > 0 && (
          <div className="route-band" aria-hidden>
            {(['must', 'maybe', 'unsorted', 'skip'] as Status[]).map((s) => {
              const n = spots.filter((x) => x.status === s).length;
              return n ? <i key={s} className={`s-${s}`} style={{ flexGrow: n }} /> : null;
            })}
          </div>
        )}
        <nav className={`tabs${showToday ? ' five' : ''}`} aria-label="主要頁面">
          {TABS.filter(([r]) => r !== 'today' || showToday).map(([r, label, Icon]) => (
            <a key={r} href={`#${r}`} aria-current={route === r ? 'page' : undefined} onClick={() => go(r)}>
              <Icon aria-hidden />
              <span>{label}</span>
              {r === 'collect' && unsorted > 0 && <i className="badge">{unsorted}</i>}
              {r === 'plan' && planChanges > 0 && route !== 'plan' && <i className="badge dot-badge" aria-label="行程有自動更新" />}
            </a>
          ))}
        </nav>
      </header>

      <main>
        {route === 'today' && <Today />}
        {route === 'explore' && (
          <Suspense fallback={<div className="explore loading" aria-busy="true" />}>
            <Explore />
          </Suspense>
        )}
        {route === 'collect' && <Collect />}
        {route === 'spots' && <Spots initial={spotsView} />}
        {route === 'plan' && <Itinerary toast={toast} />}
        {route === 'settings' && <Settings toast={toast} />}
      </main>

      {toastMsg && (
        <div className={`toast ${toastMsg.kind}`} role="status">
          <span onClick={closeToast}>{toastMsg.text}</span>
          {toastMsg.action && (
            <button
              className="toast-act"
              onClick={() => {
                toastMsg.action!.run();
                closeToast();
              }}
            >
              {toastMsg.action.label}
            </button>
          )}
        </div>
      )}
      {keyOpen && <KeySheet />}
      {tripSheet && <TripSheet mode={tripSheet} />}
      {installOpen && !keyOpen && !tripSheet && tourStep === null && <InstallSheet />}
      {tourStep !== null && <Tour />}
    </div>
  );
}
