import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BedDouble, Check, Clock, Info, MapPin, Navigation, Plane, RotateCcw, SkipForward, Utensils, X } from 'lucide-react';
import { useStore } from '../store';
import { go, useUI } from '../ui';
import type { Spot } from '../types';
import { PACE, dateLabel, dayInfos, dur, fmt, legBetween } from '../plan/time';
import { minuteOfDay, todayState, tripDayIndex, visitKey, type Visit } from '../plan/today';
import { MODE_LABEL, transitOption } from '../plan/transport';
import { tripAirports } from '../plan/flight';
import { dayColor } from '../plan/colors';
import { gmNavigate, gmNavigateTo } from '../maps';
import { GM_MODE, MODE_ICON, RouteSteps, shortFare } from '../components/LegRow';
import { Highlights, Tips } from '../components/SpotInfo';
import { Photo } from '../components/Photo';

/**
 * 旅途中：今天的下一站、怎麼去、一鍵導航。
 * 依現在的時間和每一站的進度（到了、離開、跳過）重算後面的時間。
 * 出發前可以預覽任何一天：時間照原本的安排，按鈕會模擬，不會存起來。
 */
export function Today() {
  const { trip, plan, spots, stays, visits, setVisit, clearVisits } = useStore();
  const previewDay = useUI((s) => s.todayDay);
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    // 手機切回來時計時器可能被暫停過，回到前景就馬上更新時間
    const tick = () => setClock(new Date());
    const t = setInterval(tick, 30000);
    const onShow = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', tick);
    window.addEventListener('hashchange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', tick);
      window.removeEventListener('hashchange', tick);
    };
  }, []);
  const liveDay = tripDayIndex(trip, clock);
  const live = liveDay !== null && (previewDay === null || previewDay === liveDay);
  const day = live ? liveDay! : (previewDay ?? 0);
  const [sim, setSim] = useState<Record<string, Visit>>({});
  const [driver, setDriver] = useState<Spot | null>(null);
  const infos = useMemo(() => dayInfos(trip), [trip]);
  const info = infos[day];
  const byId = useMemo(() => new Map(spots.map((s) => [s.id, s])), [spots]);
  const aps = useMemo(() => tripAirports(trip, spots.filter((s) => s.status === 'must' || s.status === 'maybe')), [trip, spots]);

  if (!plan || !info)
    return (
      <section className="view today">
        <div className="terminal">
          <h2>還沒有行程</h2>
          <p>排好行程後，旅行當天這裡會顯示下一站、怎麼去，還有一鍵導航。</p>
          <button className="primary" onClick={() => go('plan')}>
            去排行程
          </button>
        </div>
      </section>
    );

  const stops = (plan.days[day] ?? []).map((id) => byId.get(id)).filter((s): s is Spot => !!s && (s.status === 'must' || s.status === 'maybe'));
  const vis = live ? visits : sim;
  const last = day === trip.days - 1 && trip.days > 1;
  const startStay = day > 0 ? (stays[day - 1] ?? null) : null;
  const endStay = !last ? (stays[day] ?? null) : null;
  // 預覽時用「模擬的現在」：最後一個動作的時間，還沒動作就當作出門前（開始前一小時）
  const simNow = Math.max(info.start - 60, ...Object.entries(sim).filter(([k]) => k.startsWith(`${day}:`)).flatMap(([, v]) => [v.arrived ?? 0, v.left ?? 0]));
  const now = live ? minuteOfDay(clock) : simNow;
  const st = todayState(stops, vis, day, info, trip, now, plan.legModes, startStay);
  const key = (s: Spot) => visitKey(day, s.id);
  const put = (s: Spot, v: Visit | null) => {
    if (live) setVisit(key(s), v);
    else {
      const next = { ...sim };
      if (v) next[key(s)] = v;
      else delete next[key(s)];
      setSim(next);
    }
  };
  const pickDay = (d: number) => {
    useUI.setState({ todayDay: d === liveDay ? null : d });
    setSim({});
  };
  const areas = [...new Set(stops.map((s) => s.area))].slice(0, 3).join('、');
  const finishedAll = !st.here && !st.next;
  const mult = PACE[trip.pace].stay;

  return (
    <section className="view today" style={{ '--day': dayColor(day) } as React.CSSProperties}>
      <header className="today-head">
        <div className="today-title">
          {live ? (
            <span className="live-tag">
              <i />
              旅途中
            </span>
          ) : (
            <span className="preview-tag">預覽</span>
          )}
          <h2>
            第 {day + 1} 天{info.date && <small> {dateLabel(info.date)}</small>}
          </h2>
          {areas && <p>{areas}</p>}
        </div>
        <div className="today-progress" aria-label={`已完成 ${st.done.length} / ${stops.length} 站`}>
          {stops.map((s) => (
            <i key={s.id} className={st.done.includes(s) ? 'done' : st.here?.spot === s ? 'here' : ''} />
          ))}
        </div>
        <div className="chips scroll" role="group" aria-label="看哪一天">
          {infos.map((_, k) => (
            <button key={k} className="chip" aria-pressed={k === day} onClick={() => pickDay(k)}>
              {k === liveDay ? '今天' : `第 ${k + 1} 天`}
            </button>
          ))}
        </div>
      </header>

      {!live && (
        <p className="hint preview-note">
          <Info aria-hidden />
          {liveDay === null ? '旅行期間打開 App 會直接顯示當天，時間依現在重算。' : '這是預覽，不會記錄進度。'}
          可以按「到了」「離開」試試看。
        </p>
      )}

      {(st.late > 20 || st.overtime > 15) && !finishedAll && (
        <div className="late">
          <AlertTriangle aria-hidden />
          <div>
            <p>
              {st.late > 20 ? `比預定晚了 ${dur(st.late)}` : '時間有點趕'}
              {st.overtime > 15 ? `，照這樣會比預定的 ${fmt(info.end)} 晚 ${dur(st.overtime)} 結束。` : '，後面的時間還夠。'}
            </p>
            {st.skippable.length > 0 && (
              <ul>
                {st.skippable.map((s) => (
                  <li key={s.id}>
                    <span>
                      可以跳過 <b>{s.nameZh}</b>（可去，省約 {dur(s.stayMinutes * mult)}）
                    </span>
                    <button className="small" onClick={() => put(s, { skipped: true })}>
                      跳過
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {stops.length === 0 && (
        <div className="terminal">
          <h2>今天自由活動</h2>
          <p>這天沒有排景點，可以逛街、休息，或到行程頁加幾個附近的景點。</p>
        </div>
      )}

      {st.here && (
        <article className="now-card here">
          <Photo s={st.here.spot} className="now-photo" />
          <div className="now-body">
            <p className="now-label">現在在</p>
            <h3>{st.here.spot.nameZh}</h3>
            <p className="now-time">
              <Clock aria-hidden />
              {st.here.until > now ? (
                <span>
                  預計停留到 <b>{fmt(st.here.until)}</b>（還有 {dur(st.here.until - now)}）
                </span>
              ) : (
                <span>
                  原本預計 <b>{fmt(st.here.due)}</b> 離開，已經多待 {dur(Math.max(0, now - st.here.due))}
                </span>
              )}
            </p>
            <div className="now-info">
              <Highlights s={st.here.spot} />
              <Tips s={st.here.spot} />
            </div>
            <button className="primary big wide" onClick={() => put(st.here!.spot, { ...vis[key(st.here!.spot)], left: live ? now : st.here!.until })}>
              {st.next ? `離開，去下一站：${st.next.item.spot.nameZh}` : '離開，今天的景點都走完了'}
            </button>
          </div>
        </article>
      )}

      {st.next && !st.here && <NextCard st={st} now={now} startStay={startStay} day={day} onArrive={(s, at) => put(s, { arrived: live ? now : at })} onSkip={(s) => put(s, { skipped: true })} onDriver={setDriver} airport={day === 0 ? aps.arr.name : null} />}

      {st.next && st.here && <UpNext st={st} onDriver={setDriver} />}

      {st.later.length > 0 && (
        <section className="panel later">
          <h3>接下來</h3>
          <ol>
            {st.later.map((it, k) =>
              it.kind === 'meal' ? (
                <li key={`m${k}`} className="meal">
                  <time>{fmt(it.at)}</time>
                  <span>
                    <Utensils aria-hidden />
                    {it.meal === 'lunch' ? '午餐' : '晚餐'}
                  </span>
                </li>
              ) : (
                <li key={it.spot.id}>
                  <time>{fmt(it.arrive)}</time>
                  <span>
                    {it.spot.nameZh}
                    {it.leg && <small>{MODE_LABEL[it.leg.mode]} {dur(it.leg.minutes)}</small>}
                  </span>
                </li>
              ),
            )}
          </ol>
        </section>
      )}

      {stops.length > 0 && (
        <section className={`panel end-card${finishedAll ? ' finished' : ''}`}>
          {finishedAll && <h3>今天的景點都走完了</h3>}
          {last ? (
            <>
              <p>
                <Plane aria-hidden />
                前往{aps.dep.name}
                {trip.flight?.takeoff ? `，${trip.flight.takeoff} 起飛，${trip.leaveTime} 前要出發` : `，預定 ${trip.leaveTime} 前出發`}
              </p>
              <a className="btn" href={gmNavigateTo(aps.dep.name, 'transit')} target="_blank" rel="noopener">
                <Navigation aria-hidden />
                導航到機場
              </a>
            </>
          ) : (
            <>
              <p>
                <BedDouble aria-hidden />
                {endStay ? `結束後回${endStay.name}` : '結束後回住宿'}，預計 {fmt(st.finish)}
              </p>
              {endStay ? (
                <a className="btn" href={gmNavigateTo(endStay.search, 'transit')} target="_blank" rel="noopener">
                  <Navigation aria-hidden />
                  導航回住宿區
                </a>
              ) : (
                <button className="small" onClick={() => go('plan')}>
                  到行程頁選住宿
                </button>
              )}
            </>
          )}
        </section>
      )}

      {st.done.length > 0 && (
        <section className="done-list">
          <h3>去過了</h3>
          <ul>
            {st.done.map((s) => (
              <li key={s.id}>
                {vis[key(s)]?.skipped ? <SkipForward aria-hidden /> : <Check aria-hidden />}
                <span>
                  {s.nameZh}
                  <small>{vis[key(s)]?.skipped ? '跳過' : vis[key(s)]?.left !== undefined ? `${fmt(vis[key(s)]!.arrived ?? vis[key(s)]!.left!)}–${fmt(vis[key(s)]!.left!)}` : ''}</small>
                </span>
                <button className="link" onClick={() => put(s, null)}>
                  <RotateCcw aria-hidden />
                  改回
                </button>
              </li>
            ))}
          </ul>
          {live && (
            <button className="link reset" onClick={() => clearVisits(day)}>
              重設今天的進度
            </button>
          )}
        </section>
      )}

      {driver && <DriverCard s={driver} onClose={() => setDriver(null)} />}
    </section>
  );
}

type St = ReturnType<typeof todayState>;

/** 下一站：怎麼去、幾點到、一鍵導航 */
function NextCard({
  st,
  now,
  startStay,
  day,
  onArrive,
  onSkip,
  onDriver,
  airport,
}: {
  st: St;
  now: number;
  startStay: { name: string; lat: number; lng: number } | null;
  day: number;
  onArrive: (s: Spot, at: number) => void;
  onSkip: (s: Spot) => void;
  onDriver: (s: Spot) => void;
  airport: string | null;
}) {
  const { item, fromHotel } = st.next!;
  const s = item.spot;
  const leg = item.leg;
  const basic = fromHotel && startStay ? legBetween(startStay, s) : null;
  const mode = leg?.mode ?? (basic?.mode === 'walk' ? 'walk' : 'transit');
  const Icon = MODE_ICON[mode];
  const leaveBy = leg ? item.arrive - leg.minutes : basic ? item.arrive - basic.minutes : null;
  // 搭電車的話，列出走到哪站、搭哪條線、在哪轉車
  const steps = mode !== 'transit' ? undefined : leg ? leg.steps : basic && startStay ? transitOption(startStay, s).steps : undefined;
  return (
    <article className="now-card">
      <Photo s={s} className="now-photo" />
      <div className="now-body">
        <p className="now-label">{st.done.length ? '下一站' : '第一站'}</p>
        <h3>{s.nameZh}</h3>
        <p className="now-ja" lang="ja">
          {s.nameJa}
        </p>
        <p className="now-time">
          <Clock aria-hidden />
          <span>
            預計 <b>{fmt(item.arrive)}</b> 到，停留約 {dur(item.leave - item.arrive)}
            {leaveBy !== null && leaveBy > now + 5 && <small>（{fmt(leaveBy)} 出發就好）</small>}
          </span>
        </p>
        {item.notes.map((n, j) => (
          <p key={j} className={`note ${n.level}`}>
            {n.level === 'warn' ? <AlertTriangle aria-hidden /> : <Info aria-hidden />}
            {n.text}
          </p>
        ))}
        <div className="how">
          <Icon aria-hidden />
          <span>
            {fromHotel
              ? `從${startStay ? startStay.name : day === 0 && airport ? `${airport}或住宿` : '住宿'}出發，${MODE_LABEL[mode]}${basic ? `約 ${dur(basic.minutes)}` : ''}`
              : `${MODE_LABEL[mode]} ${dur(leg!.minutes)}${leg!.mode !== 'walk' ? `，${shortFare(leg!)}` : ''}`}
          </span>
        </div>
        {steps && <RouteSteps steps={steps} />}
        <div className="now-actions">
          <a className="btn primary big" href={gmNavigate(s, GM_MODE[mode])} target="_blank" rel="noopener">
            <Navigation aria-hidden />
            導航
          </a>
          <button className="big" onClick={() => onArrive(s, item.arrive)}>
            <MapPin aria-hidden />
            到了
          </button>
        </div>
        <div className="row">
          {(mode === 'taxi' || mode === 'car') && (
            <button className="small" onClick={() => onDriver(s)}>
              給司機看
            </button>
          )}
          <button className="small ghost" onClick={() => onSkip(s)}>
            <SkipForward aria-hidden />
            跳過這站
          </button>
        </div>
      </div>
    </article>
  );
}

/** 在景點裡的時候，下一站先小小地預告 */
function UpNext({ st, onDriver }: { st: St; onDriver: (s: Spot) => void }) {
  const { item } = st.next!;
  const leg = item.leg;
  const Icon = leg ? MODE_ICON[leg.mode] : Navigation;
  return (
    <section className="panel up-next">
      <p className="now-label">下一站</p>
      <div className="up-row">
        <div>
          <b>{item.spot.nameZh}</b>
          <small>
            <Icon aria-hidden />
            {leg ? `${MODE_LABEL[leg.mode]} ${dur(leg.minutes)}，` : ''}預計 {fmt(item.arrive)} 到
          </small>
        </div>
        <a className="btn small" href={gmNavigate(item.spot, leg ? GM_MODE[leg.mode] : 'transit')} target="_blank" rel="noopener">
          <Navigation aria-hidden />
          導航
        </a>
      </div>
      {leg && (leg.mode === 'taxi' || leg.mode === 'car') && (
        <button className="small" onClick={() => onDriver(item.spot)}>
          給司機看
        </button>
      )}
    </section>
  );
}

/** 搭計程車：把日文名稱放大給司機看 */
function DriverCard({ s, onClose }: { s: Spot; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  return (
    <dialog ref={dlg} className="sheet driver" onClose={onClose} onClick={() => dlg.current?.close()}>
      <div className="sheet-in">
        <header>
          <span className="hint">給司機看</span>
          <button className="icon" aria-label="關閉">
            <X />
          </button>
        </header>
        <p className="driver-ja" lang="ja">
          {s.nameJa}
        </p>
        <p className="driver-sub" lang="ja">
          までお願いします
        </p>
        <p className="hint">{s.nameZh}</p>
      </div>
    </dialog>
  );
}
