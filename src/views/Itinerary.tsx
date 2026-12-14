import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CarFront,
  BedDouble,
  CalendarDays,
  Plane,
  ChevronDown,
  Info,
  Map as MapIcon,
  Minus,
  Navigation,
  Plus,
  Shuffle,
  Sparkles,
  Utensils,
  Wand2,
  X,
} from 'lucide-react';
import { useStore } from '../store';
import type { Pace, Spot } from '../types';
import { buildPlan, planKey } from '../plan/assign';
import { FATIGUE_LABEL, computeDay, orderDay, type DayResult, type Fatigue } from '../plan/schedule';
import { PACE, dateLabel, dayInfos, dur, fmt, legBetween, type DayInfo } from '../plan/time';
import { dayColor } from '../plan/colors';
import { gmNavigate } from '../maps';
import { Highlights, Tips, mentionCount } from '../components/SpotInfo';
import { Photo } from '../components/Photo';
import { Lodging } from './Lodging';
import { LegRow } from '../components/LegRow';
import { CAR_DAY_YEN, DEFAULT_TRANSPORT, PRIORITY_LABEL, legKey, yen, type Mode, type Priority } from '../plan/transport';
import type { Stay } from '../plan/hubs';

/** 依節奏決定哪種疲勞程度要提醒 */
const ALERT: Record<Pace, Fatigue[]> = { relaxed: ['tiring', 'exhausting'], normal: ['exhausting'], packed: [] };

export function Itinerary({ toast, showDayOnMap }: { toast: (t: string, k?: 'ok' | 'err') => void; showDayOnMap: (day: number) => void }) {
  const { trip, setTrip, spots, plan, setPlan, moveInPlan, setDay, stays, setLegMode, settings } = useStore();
  const transport = trip.transport ?? DEFAULT_TRANSPORT;
  const setTransport = (t: Partial<typeof transport>) => setTrip({ transport: { ...transport, ...t } });
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'days' | 'stay'>('days');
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
  const stale = plan && plan.key !== planKey(trip);

  function build() {
    const ds = buildPlan(spots, trip);
    setPlan({ days: ds, builtAt: Date.now(), key: planKey(trip) });
    const n = ds.flat().length;
    toast(`排好了：${trip.days} 天共 ${n} 個景點`);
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
  if (plan && mustLeft) alerts.push({ text: `還有 ${mustLeft} 個必去景點沒排進去` });

  return (
    <section className="view itinerary">
      <details className={`panel trip-bar${plan ? '' : ' no-plan'}`} open={!plan || undefined}>
        <summary>
          <span className="tb-sum">
            <b>{infos[0]?.date ? `${dateLabel(infos[0].date)}出發` : '日期未定'}，{trip.days} 天</b>
            <small>
              {PACE[trip.pace].label}節奏，{trip.arriveTime} 抵達，{trip.leaveTime} 回程
            </small>
          </span>
          <span className="tb-edit">
            調整
            <ChevronDown aria-hidden />
          </span>
        </summary>
        <div className="tb-grid">
          <label>
            出發日期
            <input type="date" value={trip.startDate} onChange={(e) => setTrip({ startDate: e.target.value })} />
          </label>
          <div className="field">
            <span>天數</span>
            <div className="stepper">
              <button aria-label="少一天" disabled={trip.days <= 1} onClick={() => setTrip({ days: trip.days - 1 })}>
                <Minus />
              </button>
              <b>{trip.days}</b>
              <button
                aria-label="多一天"
                disabled={trip.days >= 21}
                onClick={() => setTrip({ days: trip.days + 1 })}
              >
                <Plus />
              </button>
            </div>
          </div>
          <label>
            第一天幾點開始玩
            <input type="time" value={trip.arriveTime} onChange={(e) => setTrip({ arriveTime: e.target.value || '14:00' })} />
          </label>
          <label>
            最後一天幾點結束
            <input type="time" value={trip.leaveTime} onChange={(e) => setTrip({ leaveTime: e.target.value || '12:00' })} />
          </label>
        </div>
        <div className="field">
          <span>節奏</span>
          <div className="seg pace" role="radiogroup" aria-label="節奏">
            {(Object.keys(PACE) as Pace[]).map((p) => (
              <button key={p} role="radio" aria-checked={trip.pace === p} onClick={() => setTrip({ pace: p })}>
                {PACE[p].label}
                <small>
                  {PACE[p].start}–{PACE[p].end}
                </small>
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>交通方式</span>
          <div className="seg pace" role="radiogroup" aria-label="交通方式偏好">
            {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
              <button key={p} role="radio" aria-checked={transport.priority === p} onClick={() => setTransport({ priority: p })}>
                {PRIORITY_LABEL[p]}
                <small>{p === 'save' ? '多搭電車、多走路' : p === 'balance' ? '看情況搭計程車' : '能搭車就搭車'}</small>
              </button>
            ))}
          </div>
          <div className="tp-row">
            <label className="check">
              <input type="checkbox" checked={transport.taxi} onChange={(e) => setTransport({ taxi: e.target.checked })} />
              <span>可以搭計程車</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={transport.car} onChange={(e) => setTransport({ car: e.target.checked })} />
              <span>可以租車自駕（台灣駕照要帶日文譯本）</span>
            </label>
            <div className="tp-people">
              <span>幾個人</span>
              <div className="stepper">
                <button aria-label="少一人" disabled={transport.people <= 1} onClick={() => setTransport({ people: transport.people - 1 })}>
                  <Minus />
                </button>
                <b>{transport.people}</b>
                <button aria-label="多一人" disabled={transport.people >= 8} onClick={() => setTransport({ people: transport.people + 1 })}>
                  <Plus />
                </button>
              </div>
            </div>
          </div>
          <p className="hint">每段路會比較走路、電車、計程車{transport.car ? '、自駕' : ''}的時間和費用，自動選最划算的；計程車和租車費用由同行的人分攤。點每段交通可以自己換。</p>
        </div>
        <p className="hint">第一天：落地、入境、到飯店放行李大約要 2~3 小時。最後一天：在機場要提早 2 小時，加上到機場的交通時間。</p>
        {!plan ? (
          <button className="primary wide" disabled={!candidates} onClick={build}>
            <Wand2 aria-hidden />
            自動排行程
          </button>
        ) : (
          !stale && (
            <button className="rebuild-in" disabled={!candidates} onClick={build}>
              <Wand2 aria-hidden />
              重新自動排行程（會覆蓋手動調整）
            </button>
          )
        )}
        {!candidates && <p className="hint">先到「分類」把景點標成必去或可去。</p>}
      </details>
      {stale && (
        <div className="rebuild">
          <p className="warn-text">旅行設定改過了，重新排才會套用（手動調整的順序會被覆蓋）。</p>
          <button className="primary" disabled={!candidates} onClick={build}>
            <Wand2 aria-hidden />
            重新自動排行程
          </button>
        </div>
      )}

      {plan && (
        <div className="modes plan-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'days'} onClick={() => setTab('days')}>
            <CalendarDays aria-hidden />
            每日行程
          </button>
          <button role="tab" aria-selected={tab === 'stay'} onClick={() => setTab('stay')}>
            <BedDouble aria-hidden />
            住宿
          </button>
        </div>
      )}
      {plan && tab === 'stay' && <Lodging days={days} infos={infos} />}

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
              onMove={(id, to, idx) => moveInPlan(id, to, idx)}
              onReorder={() => reorder(i)}
              onLighten={() => lighten(i)}
              onMap={() => showDayOnMap(i)}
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
                    <select aria-label={`把 ${s.nameZh} 加到`} value="" onChange={(e) => moveInPlan(s.id, Number(e.target.value))}>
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
        </>
      )}
    </section>
  );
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
                  ? '結束，前往機場'
                  : to
                    ? `結束，回${to.name}住宿（${legText(spots[spots.length - 1], to)}）`
                    : `結束，回住宿（預定 ${fmt(info.end)} 前）`}
            </span>
          </li>
          {!r.overtime && info.end - r.finish >= 120 && (
            <li className="tl-free">
              還有約 {dur(Math.floor((info.end - r.finish) / 30) * 30)} 空檔，可以到<a href="#list">清單</a>找附近景點，或留著慢慢逛街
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
