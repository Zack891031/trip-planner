import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CarFront,
  BedDouble,
  CalendarDays,
  Wallet,
  Plane,
  PlaneLanding,
  ChevronRight,
  Info,
  Map as MapIcon,
  Navigation,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Settings2,
  Shuffle,
  Sparkles,
  Utensils,
  Wand2,
  X,
} from 'lucide-react';
import { useStore } from '../store';
import type { Pace, Spot } from '../types';
import { insertInto } from '../plan/assign';
import { findNearby } from '../importer';
import { distanceKm } from '../geo';
import { STATUS_LABEL, type PlanChange } from '../types';
import { buildItinerary } from '../actions';
import { go, openTrip, useUI } from '../ui';
import { hasFlight, tripAirports } from '../plan/flight';
import { capacity } from '../plan/capacity';
import { segments } from '../plan/lodging';
import { MapView } from '../components/MapView';
import { CapacityMeter } from '../components/CapacityMeter';
import { FATIGUE_LABEL, computeDay, orderDay, type DayResult, type Fatigue } from '../plan/schedule';
import { PACE, dateLabel, dayInfos, dur, fmt, legBetween, type DayInfo } from '../plan/time';
import { dayColor } from '../plan/colors';
import { gmNavigate } from '../maps';
import { Highlights, Tips, mentionCount } from '../components/SpotInfo';
import { Photo } from '../components/Photo';
import { Lodging } from './Lodging';
import { Budget } from './Budget';
import { LegRow } from '../components/LegRow';
import { CAR_DAY_YEN, DEFAULT_TRANSPORT, legKey, yen, type Mode } from '../plan/transport';
import type { Stay } from '../plan/hubs';

/** 依節奏決定哪種疲勞程度要提醒 */
const ALERT: Record<Pace, Fatigue[]> = { relaxed: ['tiring', 'exhausting'], normal: ['exhausting'], packed: [] };

export function Itinerary({ toast }: { toast: (t: string, k?: 'ok' | 'err') => void }) {
  const { trip, setTrip, spots, plan, moveInPlan, setDay, stays, setLegMode, settings, setStatus, pinSpot, clearChanges } = useStore();
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const nearbyBusy = useUI((x) => x.nearbyBusy);
  const transport = trip.transport ?? DEFAULT_TRANSPORT;
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'days' | 'map' | 'stay' | 'budget'>('days');
  const [mapDay, setMapDay] = useState(-1);
  const aps = useMemo(() => tripAirports(trip, spots.filter((s) => s.status === 'must' || s.status === 'maybe')), [trip, spots]);
  const cap = useMemo(() => capacity(spots, trip), [spots, trip]);
  const unsorted = spots.filter((s) => s.status === 'unsorted').length;
  const infos = useMemo(() => dayInfos(trip), [trip]);
  const byId = useMemo(() => new Map(spots.map((s) => [s.id, s])), [spots]);

  // 只排必去和可去；被改成「不去」或刪掉的景點自動從行程拿掉
  const days: Spot[][] = infos.map((_, i) =>
    (plan?.days[i] ?? []).map((id) => byId.get(id)).filter((s): s is Spot => !!s && (s.status === 'must' || s.status === 'maybe')),
  );
  const results = days.map((d, i) => computeDay(d, infos[i], trip, plan?.legModes));
  const planned = new Set(days.flat().map((s) => s.id));
  const pool = spots
    .filter((s) => (s.status === 'must' || s.status === 'maybe') && !planned.has(s.id))
    .sort((a, b) => (a.status === b.status ? mentionCount(b) - mentionCount(a) : a.status === 'must' ? -1 : 1));
  const candidates = spots.filter((s) => s.status === 'must' || s.status === 'maybe').length;
  const pins = plan?.pins ?? {};

  function build() {
    // 天數還沒決定：照建議的天數排
    if (trip.daysTbd) setTrip({ days: cap.suggest, daysTbd: false });
    const n = buildItinerary();
    setTab('days');
    toast(`排好了：${useStore.getState().trip.days} 天共 ${n} 個景點`);
  }

  function reorder(i: number) {
    setDay(i, orderDay(days[i], infos[i], trip).map((s) => s.id));
    toast(`第 ${i + 1} 天已重新排順序`);
  }

  /** 把「可去」景點一個個拿掉，直到這天不再太累或超時 */
  function lighten(i: number) {
    let list = [...days[i]];
    const removed: Spot[] = [];
    const bad = (r: DayResult) => ALERT[trip.pace].includes(r.fatigue) || r.overtime > 30;
    while (bad(computeDay(list, infos[i], trip, plan?.legModes))) {
      const maybes = list.filter((s) => s.status === 'maybe');
      if (!maybes.length) break;
      const drop = maybes.reduce((a, b) => (mentionCount(b) < mentionCount(a) || (mentionCount(b) === mentionCount(a) && b.stayMinutes > a.stayMinutes) ? b : a));
      list = list.filter((s) => s !== drop);
      removed.push(drop);
    }
    if (!removed.length) return toast('這天都是必去景點，請手動把一些移到別天', 'err');
    setDay(i, orderDay(list, infos[i], trip).map((s) => s.id));
    toast(`已把 ${removed.map((s) => s.nameZh).join('、')} 移到「還沒排進去」`);
  }

  /** 這天結束得早：列出附近還沒排進去、時間塞得下的景點 */
  function gapFor(i: number): { free: number; picks: GapPick[] } | null {
    const r = results[i];
    const d = days[i];
    const free = infos[i].end - r.finish;
    if (!d.length || r.overtime > 0 || free < 90) return null;
    const mult = PACE[trip.pace].stay;
    const picks = spots
      .filter((x) => (x.status === 'unsorted' || x.status === 'maybe' || x.status === 'must') && !planned.has(x.id))
      .map((x) => {
        const near = d.reduce((a, b) => (distanceKm(b, x) < distanceKm(a, x) ? b : a));
        return { spot: x, near, km: distanceKm(near, x), minutes: x.stayMinutes * mult };
      })
      .filter((p) => p.km <= 2.5 && p.minutes + legBetween(p.near, p.spot).minutes <= free + 15)
      .sort((a, b) => mentionCount(b.spot) - mentionCount(a.spot) || a.km - b.km)
      .slice(0, 3)
      .map(({ spot, near, minutes }) => ({ spot, near, minutes }));
    return { free, picks };
  }

  function addGap(x: Spot, i: number) {
    if (!plan) return;
    setDay(i, insertInto(plan.days[i] ?? [], x, i, spots, trip));
    pinSpot(x.id, i);
    // 還沒分類的，加進行程就當作可去
    if (x.status === 'unsorted' || x.status === 'skip') setStatus(x.id, 'maybe');
    toast(`${x.nameZh} 加進第 ${i + 1} 天`);
  }

  // 整趟的提醒
  const alerts: { text: string; day?: number }[] = [];
  results.forEach((r, i) => {
    if (r.overtime > 20) alerts.push({ text: `第 ${i + 1} 天會超過預定結束時間 ${dur(r.overtime)}`, day: i });
    else if (ALERT[trip.pace].includes(r.fatigue)) alerts.push({ text: `第 ${i + 1} 天${FATIGUE_LABEL[r.fatigue]}（約 ${(r.steps / 10000).toFixed(1)} 萬步）`, day: i });
    const closed = r.items.filter((it) => it.kind === 'spot' && it.notes.some((n) => n.level === 'warn' && n.text.includes('公休')));
    for (const it of closed) if (it.kind === 'spot') alerts.push({ text: `${it.spot.nameZh} 在第 ${i + 1} 天公休`, day: i });
  });
  for (let i = 1; i < results.length; i++) {
    const heavy = (r: DayResult) => r.fatigue === 'tiring' || r.fatigue === 'exhausting';
    if (heavy(results[i - 1]) && heavy(results[i]) && trip.pace !== 'packed')
      alerts.push({ text: `第 ${i}、${i + 1} 天連續偏累，${i + 2 <= trip.days ? `第 ${i + 2} 天` : '之後'}排輕鬆一點` });
  }
  const mustLeft = pool.filter((s) => s.status === 'must').length;
  const f = trip.flight;
  const arrivalText = f?.land ? `${f.land} 降落${aps.arr.name}，入境、放行李後開始玩` : null;
  const departureText = f?.takeoff ? `${aps.dep.name} ${f.takeoff} 起飛` : null;
  if (plan && mustLeft) alerts.push({ text: `還有 ${mustLeft} 個必去景點沒排進去` });

  return (
    <section className="view itinerary">
      <button className="trip-bar" onClick={() => openTrip()}>
        <span className="tb-sum">
          <b>
            {infos[0]?.date ? `${dateLabel(infos[0].date)}出發` : '日期未定'}，{trip.daysTbd ? '天數未定' : `${trip.days} 天`}
          </b>
          <small>
            {PACE[trip.pace].label}節奏，{transport.people} 人，
            {hasFlight(trip) ? `${aps.arr.name}${aps.dep.code !== aps.arr.code ? `進、${aps.dep.name}出` : '進出'}` : `第一天 ${trip.arriveTime} 開始、最後一天 ${trip.leaveTime} 結束`}
          </small>
        </span>
        <span className="tb-edit">
          <Settings2 aria-hidden />
          調整
        </span>
      </button>

      {!candidates ? (
        <div className="terminal">
          <h2>還沒有要去的景點</h2>
          <p>先加入旅遊文章，把想去的景點標成必去或可去，這裡就會幫你排成每天的行程。</p>
          <button className="primary" onClick={() => go('collect')}>
            去收集景點
          </button>
        </div>
      ) : !plan ? (
        <div className="plan-start">
          <CapacityMeter />
          {unsorted > 0 && (
            <button className="next-bar" onClick={() => go('collect')}>
              <span>
                還有 <b>{unsorted}</b> 個景點沒分類，分完再排會比較完整
              </span>
              <span className="go">
                去分類
                <ChevronRight aria-hidden />
              </span>
            </button>
          )}
          <button className="primary big wide" onClick={build}>
            <Wand2 aria-hidden />
            {trip.daysTbd ? `排 ${cap.suggest} 天的行程` : '自動排行程'}
          </button>
          <p className="hint">會把必去全部排進去，時間夠再補可去；同一區的排在同一天，並依節奏控制每天的疲勞度。排好後都可以自己調整。</p>
        </div>
      ) : null}

      {plan && (
        <div className="modes plan-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'days'} onClick={() => setTab('days')}>
            <CalendarDays aria-hidden />
            每日行程
          </button>
          <button role="tab" aria-selected={tab === 'map'} onClick={() => setTab('map')}>
            <MapIcon aria-hidden />
            地圖
          </button>
          <button role="tab" aria-selected={tab === 'stay'} onClick={() => setTab('stay')}>
            <BedDouble aria-hidden />
            住宿
          </button>
          <button role="tab" aria-selected={tab === 'budget'} onClick={() => setTab('budget')}>
            <Wallet aria-hidden />
            預算
          </button>
        </div>
      )}
      {plan && tab === 'stay' && <Lodging days={days} infos={infos} airports={aps} />}
      {plan && tab === 'budget' && <Budget days={days} infos={infos} airports={aps} onStay={() => setTab('stay')} />}
      {plan && tab === 'map' && (
        <div className="mapview plan-map">
          <div className="chips scroll" role="group" aria-label="顯示哪一天">
            <button className="chip" aria-pressed={mapDay === -1} onClick={() => setMapDay(-1)}>
              全部
            </button>
            {infos.map((_, d) => (
              <button key={d} className="chip" aria-pressed={mapDay === -1 || mapDay === d} onClick={() => setMapDay(d)}>
                <i className="dot" style={{ background: dayColor(d) }} />第 {d + 1} 天
              </button>
            ))}
          </div>
          <MapView
            spots={spots}
            onStatus={setStatus}
            days={infos.map((_, d) => (mapDay === -1 || mapDay === d ? days[d].map((x) => x.id) : null))}
            stays={segments(stays.slice(0, Math.max(0, trip.days - 1)))
              .filter((g) => g.stay && (mapDay === -1 || (mapDay >= g.from && mapDay <= g.to + 1)))
              .map((g) => ({ stay: g.stay!, label: g.from === g.to ? `第 ${g.from + 1} 晚` : `第 ${g.from + 1}～${g.to + 1} 晚` }))}
            fitKey={`day${mapDay}`}
          />
        </div>
      )}

      {plan && tab === 'days' && (
        <>
          <div className="overview" aria-label="每天的疲勞度">
            {results.map((r, i) => (
              <a key={i} href={`#day-${i + 1}`} className={`ov f-${r.fatigue}`} onClick={(e) => (e.preventDefault(), document.getElementById(`day-${i + 1}`)?.scrollIntoView({ behavior: 'smooth' }))}>
                <span className="ov-day" style={{ background: dayColor(i) }}>
                  {i + 1}
                </span>
                <span className="ov-bar">
                  <i style={{ height: `${Math.max(6, r.score)}%` }} />
                </span>
                <span className="ov-lbl">{days[i].length ? FATIGUE_LABEL[r.fatigue] : '空'}</span>
              </a>
            ))}
          </div>

          {!!plan.changes?.length && <Changes list={plan.changes} onClear={clearChanges} />}

          {alerts.length > 0 && (
            <ul className="alerts">
              {alerts.map((a, k) => (
                <li key={k}>
                  <AlertTriangle aria-hidden />
                  {a.text}
                </li>
              ))}
            </ul>
          )}

          {infos.map((info, i) => (
            <Day
              key={i}
              info={info}
              spots={days[i]}
              r={results[i]}
              total={trip.days}
              pace={trip.pace}
              onLegMode={setLegMode}
              people={transport.people}
              jpyTwd={settings.jpyTwd ?? 0.21}
              from={i > 0 ? (stays[i - 1] ?? null) : null}
              to={i < trip.days - 1 ? (stays[i] ?? null) : null}
              open={open}
              setOpen={setOpen}
              onMove={(id, to, idx) => {
                // 換到別天 = 你想要它在那天：一起固定，之後自動重排也不會移走
                const other = to >= 0 && to !== i;
                moveInPlan(id, to, idx, other);
                if (other) toast(`已移到第 ${to + 1} 天，並固定在那天`);
              }}
              pins={pins}
              onPin={(id, on) => pinSpot(id, on ? i : null)}
              gap={gapFor(i)}
              onAddGap={(x) => addGap(x, i)}
              onAskNearby={() =>
                findNearby({ around: days[i], label: `第 ${i + 1} 天附近`, done: (n) => (n ? `找到 ${n} 個，列在第 ${i + 1} 天的空檔推薦` : '附近沒有找到新的推薦') })
              }
              nearbyBusy={nearbyBusy}
              onToday={() => {
                useUI.setState({ todayDay: i });
                go('today');
              }}
              onReorder={() => reorder(i)}
              onLighten={() => lighten(i)}
              onMap={() => {
                setMapDay(i);
                setTab('map');
                scrollTo({ top: 0 });
              }}
              arrival={i === 0 ? arrivalText : null}
              departure={i === trip.days - 1 ? departureText : null}
            />
          ))}

          <div className="panel pool">
            <h2>還沒排進去（{pool.length}）</h2>
            {pool.length === 0 ? (
              <p className="hint">必去和可去的景點都排進行程了。</p>
            ) : (
              <ul>
                {pool.map((s) => (
                  <li key={s.id}>
                    <span className={`dot s-${s.status}`} />
                    <span className="nm">
                      {s.nameZh}
                      <small>
                        {s.city}
                        {s.area}，{s.status === 'must' ? '必去' : '可去'}
                      </small>
                    </span>
                    <select aria-label={`把 ${s.nameZh} 加到`} value="" onChange={(e) => moveInPlan(s.id, Number(e.target.value), undefined, true)}>
                      <option value="" disabled>
                        加到…
                      </option>
                      {infos.map((d, k) => (
                        <option key={k} value={k}>
                          第 {k + 1} 天{d.date ? ` ${dateLabel(d.date)}` : ''}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel rebuild-all">
            <h2>整趟重新排</h2>
            <p className="hint">
              加景點、改分類、改旅行設定時，行程都會自動更新。想要整趟重新分配時再用這個
              {Object.keys(pins).length ? `：固定的 ${Object.keys(pins).length} 個景點不動，其他手動調整的順序會重排。` : '：手動調整的順序會重排。把景點固定在某天，重排時就不會被移走。'}
            </p>
            {confirmRebuild ? (
              <div className="row">
                <button
                  className="primary"
                  onClick={() => {
                    setConfirmRebuild(false);
                    build();
                  }}
                >
                  <Wand2 aria-hidden />
                  確定重新排
                </button>
                <button className="ghost" onClick={() => setConfirmRebuild(false)}>
                  取消
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmRebuild(true)}>
                <Wand2 aria-hidden />
                整趟重新排
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** 自動更新改了什麼：點了跳到那天 */
function Changes({ list, onClear }: { list: PlanChange[]; onClear: () => void }) {
  const shown = list.slice(0, 5);
  return (
    <section className="changes" aria-label="行程自動更新">
      <header>
        <RefreshCw aria-hidden />
        <b>行程自動更新了</b>
        <button className="link" onClick={onClear}>
          知道了
        </button>
      </header>
      <ul>
        {shown.map((c, k) => (
          <li key={k}>
            {c.day !== undefined ? (
              <a
                href={`#day-${c.day + 1}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(`day-${c.day! + 1}`)?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                {c.text}
              </a>
            ) : (
              c.text
            )}
          </li>
        ))}
      </ul>
      {list.length > shown.length && <small>還有 {list.length - shown.length} 項較早的變動</small>}
    </section>
  );
}

/** 空檔推薦：附近還沒排進去的景點（包含還沒分類的） */
export interface GapPick {
  spot: Spot;
  near: Spot;
  minutes: number;
}

function Day(props: {
  info: DayInfo;
  spots: Spot[];
  r: DayResult;
  total: number;
  pace: Pace;
  /** 前一晚、這一晚住哪 */
  from: Stay | null;
  to: Stay | null;
  onLegMode: (key: string, m: Mode | null) => void;
  people: number;
  jpyTwd: number;
  open: string | null;
  setOpen: (id: string | null) => void;
  onMove: (id: string, day: number, index?: number) => void;
  onReorder: () => void;
  onLighten: () => void;
  onMap: () => void;
  /** 有機票時：第一天幾點降落、最後一天幾點起飛 */
  arrival: string | null;
  departure: string | null;
  pins: Record<string, number>;
  onPin: (id: string, on: boolean) => void;
  gap: { free: number; picks: GapPick[] } | null;
  onAddGap: (s: Spot) => void;
  onAskNearby: () => void;
  nearbyBusy: boolean;
  onToday: () => void;
}) {
  const { info, spots, r, total, pace, open, setOpen, onMove, from, to } = props;
  const i = info.index;
  const last = i === total - 1 && total > 1;
  const areas = [...new Set(spots.map((s) => s.area))].slice(0, 3).join('、');
  const color = dayColor(i);
  const heavy = ALERT[pace].includes(r.fatigue) || r.overtime > 30;
  const tag = i === 0 && total > 1 ? '抵達日' : i === total - 1 && total > 1 ? '回程日' : null;

  return (
    <article className="day" id={`day-${i + 1}`} style={{ '--day': color } as React.CSSProperties}>
      <header className="day-head">
        <div className="day-title">
          <span className="day-no">{i + 1}</span>
          <div>
            <h3>
              第 {i + 1} 天{info.date && <small> {dateLabel(info.date)}</small>}
              {tag && <em>{tag}</em>}
            </h3>
            <p>{areas || '還沒有安排'}</p>
          </div>
        </div>
        {spots.length > 0 && (
          <dl className="day-stats">
            <div>
              <dt>時間</dt>
              <dd>
                {fmt(info.start)}–{fmt(r.finish)}
              </dd>
            </div>
            <div>
              <dt>步數</dt>
              <dd>{(r.steps / 10000).toFixed(1)} 萬</dd>
            </div>
            <div>
              <dt>疲勞</dt>
              <dd className={`fat f-${r.fatigue}`}>{FATIGUE_LABEL[r.fatigue]}</dd>
            </div>
            <div>
              <dt>交通費／人</dt>
              <dd title={`約 NT$${Math.round(r.yen * props.jpyTwd)}`}>{yen(r.yen)}</dd>
            </div>
          </dl>
        )}
      </header>
      {r.carDay && (
        <p className="car-day">
          <CarFront aria-hidden />
          <span>
            這天建議<b>租車自駕</b>：景點比較分散，開車比搭車省很多時間。租車一天約 {yen(CAR_DAY_YEN)}（小型車含保險），{props.people > 1 ? `${props.people} 人分攤，` : ''}已算進交通費。
          </span>
        </p>
      )}

      {spots.length === 0 ? (
        <p className="day-empty">
          {info.end - info.start < 60 ? '這天時間太短，直接前往機場。' : '自由活動，可以從下方「還沒排進去」加景點，或留給購物、休息。'}
        </p>
      ) : (
        <ol className="timeline">
          {props.arrival && (
            <li className="tl-start">
              <span>
                <PlaneLanding aria-hidden />
                {props.arrival}
              </span>
            </li>
          )}
          {from && (
            <li className="tl-start">
              <span>
                <BedDouble aria-hidden />從{from.name}出發，{legText(from, spots[0])}
              </span>
            </li>
          )}
          {r.items.map((it, k) => {
            if (it.kind === 'meal')
              return (
                <li key={`m${k}`} className="tl-meal">
                  <time>{fmt(it.at)}</time>
                  <span>
                    <Utensils aria-hidden />
                    {it.meal === 'lunch' ? '午餐' : '晚餐'}，在附近找（約 {dur(it.minutes)}）
                  </span>
                </li>
              );
            const s = it.spot;
            const idx = spots.indexOf(s);
            const prev = idx > 0 ? spots[idx - 1] : null;
            return (
              <li key={s.id} className="tl-stop-wrap">
                {it.leg && prev && <LegRow leg={it.leg} from={prev} to={s} onPick={(m) => props.onLegMode(legKey(prev, s), m)} />}
                <div className={`tl-stop s-${s.status}`}>
                  <time>{fmt(it.arrive)}</time>
                  <button className="tl-main" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                    <span className="nm">
                      {s.nameZh}
                      {it.meal && <small className="meal-tag">{it.meal === 'lunch' ? '午餐' : '晚餐'}</small>}
                      {props.pins[s.id] !== undefined && <Pin className="pin-ic" aria-label="已固定在這天" />}
                    </span>
                    <span className="meta">
                      {s.status === 'maybe' ? '可去，' : ''}停留到 {fmt(it.leave)}
                    </span>
                    {it.notes.map((n, j) => (
                      <span key={j} className={`note ${n.level}`}>
                        {n.level === 'warn' ? <AlertTriangle aria-hidden /> : <Info aria-hidden />}
                        {n.text}
                      </span>
                    ))}
                  </button>
                  <Photo s={s} className="thumb" />
                  {open === s.id && (
                    <div className="tl-info">
                      <Highlights s={s} />
                      <Tips s={s} />
                    </div>
                  )}
                  {open === s.id && (
                    <div className="tl-tools">
                      <button aria-label="往前" disabled={idx === 0} onClick={() => onMove(s.id, i, idx - 1)}>
                        <ArrowUp />
                      </button>
                      <button aria-label="往後" disabled={idx === spots.length - 1} onClick={() => onMove(s.id, i, idx + 1)}>
                        <ArrowDown />
                      </button>
                      <select aria-label="移到別天" value={i} onChange={(e) => onMove(s.id, Number(e.target.value))}>
                        {Array.from({ length: total }, (_, k) => (
                          <option key={k} value={k}>
                            {k === i ? `第 ${k + 1} 天（目前）` : `移到第 ${k + 1} 天`}
                          </option>
                        ))}
                      </select>
                      <button aria-pressed={props.pins[s.id] !== undefined} onClick={() => props.onPin(s.id, props.pins[s.id] === undefined)}>
                        {props.pins[s.id] !== undefined ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                        {props.pins[s.id] !== undefined ? '取消固定' : '固定在這天'}
                      </button>
                      <a className="btn" href={gmNavigate(s)} target="_blank" rel="noopener">
                        <Navigation aria-hidden />
                        導航
                      </a>
                      <button className="ghost" onClick={() => onMove(s.id, -1)}>
                        <X aria-hidden />
                        移出行程
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
          <li className="tl-end">
            <time>{fmt(r.finish)}</time>
            <span>
              {last ? <Plane aria-hidden /> : to && <BedDouble aria-hidden />}
              {r.overtime > 0
                ? `比預定的 ${fmt(info.end)} 晚了 ${dur(r.overtime)}`
                : last
                  ? `結束，前往機場${props.departure ? `（${props.departure}）` : ''}`
                  : to
                    ? `結束，回${to.name}住宿（${legText(spots[spots.length - 1], to)}）`
                    : `結束，回住宿（預定 ${fmt(info.end)} 前）`}
            </span>
          </li>
          {props.gap && (
            <li className="tl-free">
              <p>
                還有約 <b>{dur(Math.floor(props.gap.free / 30) * 30)}</b> 空檔
                {props.gap.picks.length ? '，附近可以順便去：' : '，可以留著慢慢逛街，或找附近的景點。'}
              </p>
              {props.gap.picks.length > 0 && (
                <ul className="gap-list">
                  {props.gap.picks.map(({ spot: x, near, minutes }) => (
                    <li key={x.id}>
                      <i className={`dot s-${x.status}`} />
                      <span className="nm">
                        {x.nameZh}
                        <small>
                          {STATUS_LABEL[x.status]}，離{near.nameZh}{legText(near, x)}，逛約 {dur(minutes)}
                        </small>
                      </span>
                      <button className="small" onClick={() => props.onAddGap(x)}>
                        <Plus aria-hidden />
                        加進來
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button className="link" disabled={props.nearbyBusy} onClick={props.onAskNearby}>
                <Sparkles aria-hidden />
                {props.nearbyBusy ? '正在找…' : props.gap.picks.length ? '請 AI 再找一些附近的' : '請 AI 找這附近值得去的地方'}
              </button>
            </li>
          )}
        </ol>
      )}

      {spots.length > 0 && (
        <footer className="day-foot">
          <button onClick={props.onMap}>
            <MapIcon aria-hidden />
            地圖
          </button>
          <button onClick={props.onToday}>
            <Navigation aria-hidden />
            當天模式
          </button>
          {spots.length > 2 && (
            <button onClick={props.onReorder}>
              <Shuffle aria-hidden />
              重新排順序
            </button>
          )}
          {heavy && (
            <button className="warn-btn" onClick={props.onLighten}>
              <Sparkles aria-hidden />
              減輕這天
            </button>
          )}
        </footer>
      )}
    </article>
  );
}


/** 「步行 8 分」「搭車約 25 分」 */
function legText(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const l = legBetween(a, b);
  return l.mode === 'walk' ? `步行 ${dur(l.minutes)}` : `搭車約 ${dur(l.minutes)}`;
}
