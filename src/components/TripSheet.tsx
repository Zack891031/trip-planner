import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Lightbulb, Minus, Plane, PlaneLanding, PlaneTakeoff, Plus, X } from 'lucide-react';
import { useStore } from '../store';
import { go, useUI } from '../ui';
import type { Flight, Pace } from '../types';
import { PACE } from '../plan/time';
import { AIRPORTS } from '../plan/hubs';
import { REGIONS, airportByCode, autoName, hasFlight } from '../plan/flight';
import { DEFAULT_TRANSPORT, PRIORITY_LABEL, type Priority } from '../plan/transport';

const PACE_NOTE: Record<Pace, string> = { relaxed: '一天 2~3 個點', normal: '一天 4~5 個點', packed: '能塞就塞' };
const INTL = AIRPORTS.filter((a) => !a.domestic);
const STEPS = ['去哪、玩幾天', '機票', '怎麼玩'];

/** 旅行設定：第一次用分三步帶著填，之後從頁首「調整」打開，全部在同一頁 */
export function TripSheet({ mode }: { mode: 'setup' | 'edit' }) {
  const { trip, setTrip } = useStore();
  const [step, setStep] = useState(0);
  const dlg = useRef<HTMLDialogElement>(null);
  const setup = mode === 'setup';

  useEffect(() => {
    dlg.current?.showModal();
  }, []);

  function onClose() {
    // 第一次建立時按了關閉，也算建立好了（用預設值），不會一直跳出來
    if (setup && !useStore.getState().trip.setup) setTrip({ setup: true });
    useUI.setState({ tripSheet: null });
  }
  function done() {
    if (setup) {
      setTrip({ setup: true });
      go('collect');
    }
    dlg.current?.close();
  }

  const sections = [<Where key="w" />, <Flights key="f" />, <How key="h" />];

  return (
    <dialog ref={dlg} className="sheet trip-sheet" onClose={onClose}>
      <div className="sheet-in">
        <header>
          <div>
            {setup && <p className="ts-step">第 {step + 1} 步，共 {STEPS.length} 步</p>}
            <h2 tabIndex={-1} autoFocus key={step}>
              {setup ? (step === 0 ? '這趟旅行' : STEPS[step]) : '旅行設定'}
            </h2>
          </div>
          <button className="icon" aria-label="關閉" onClick={() => dlg.current?.close()}>
            <X />
          </button>
        </header>
        {setup && (
          <div className="ts-progress" aria-hidden>
            {STEPS.map((s, i) => (
              <i key={s} className={i <= step ? 'on' : ''} />
            ))}
          </div>
        )}

        {setup ? (
          sections[step]
        ) : (
          <>
            <label>
              旅行名稱
              <input value={trip.name} placeholder={autoName(trip)} onChange={(e) => setTrip({ name: e.target.value })} />
            </label>
            {sections.map((s, i) => (
              <section key={i} className="ts-sec">
                <h3>{STEPS[i]}</h3>
                {s}
              </section>
            ))}
          </>
        )}

        <footer className="ts-foot">
          {setup && step > 0 && (
            <button onClick={() => setStep(step - 1)}>
              <ArrowLeft aria-hidden />
              上一步
            </button>
          )}
          {setup && step === 0 && (
            <button className="ghost" onClick={done}>
              先跳過
            </button>
          )}
          {setup && step < STEPS.length - 1 ? (
            <button className="primary" onClick={() => setStep(step + 1)}>
              下一步
              <ArrowRight aria-hidden />
            </button>
          ) : (
            <button className="primary" onClick={done}>
              <Check aria-hidden />
              {setup ? '開始收集景點' : '完成'}
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}

function Stepper({ value, min, max, onChange, unit }: { value: number; min: number; max: number; onChange: (n: number) => void; unit: string }) {
  return (
    <div className="stepper">
      <button type="button" aria-label={`少一${unit}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus />
      </button>
      <b>
        {value}
        <small> {unit}</small>
      </b>
      <button type="button" aria-label={`多一${unit}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus />
      </button>
    </div>
  );
}

function Where() {
  const { trip, setTrip } = useStore();
  return (
    <div className="ts-body">
      <div className="field">
        <span>去哪裡</span>
        <div className="region-grid" role="radiogroup" aria-label="目的地">
          {REGIONS.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={trip.region === r.id} onClick={() => setTrip({ region: r.id })}>
              <b>{r.label}</b>
              <small>{r.sub}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="ts-row">
        <div className="field">
          <span>玩幾天（含抵達日、回程日）</span>
          {trip.daysTbd ? (
            <p className="tbd">還沒決定</p>
          ) : (
            <Stepper value={trip.days} min={1} max={21} unit="天" onChange={(days) => setTrip({ days })} />
          )}
          <label className="check">
            <input type="checkbox" checked={!!trip.daysTbd} onChange={(e) => setTrip({ daysTbd: e.target.checked })} />
            <span>還沒決定，先看想去哪些景點</span>
          </label>
        </div>
        <label>
          出發日期
          <span className="date-box" data-empty={!trip.startDate || undefined}>
            <input type="date" value={trip.startDate} onChange={(e) => setTrip({ startDate: e.target.value })} />
          </span>
          <small className="hint">還沒決定可以空著。有日期才能檢查公休日。</small>
        </label>
      </div>
      {trip.daysTbd && <p className="hint">分類景點時，會依你標成必去的景點告訴你大概要玩幾天。</p>}
    </div>
  );
}

function Flights() {
  const { trip, setTrip } = useStore();
  const [booked, setBooked] = useState(hasFlight(trip));
  const f = trip.flight ?? {};
  const setFlight = (p: Partial<Flight>) => setTrip({ flight: { ...f, ...p } });
  const region = REGIONS.find((r) => r.id === trip.region);

  function choose(b: boolean) {
    setBooked(b);
    if (b && !hasFlight(trip)) {
      const ap = trip.airport || region?.airport || undefined;
      setTrip({ flight: { in: ap, out: ap } });
    }
    if (!b) setTrip({ flight: undefined, arriveTime: '14:00', leaveTime: '12:00' });
  }

  return (
    <div className="ts-body">
      <div className="seg pace" role="radiogroup" aria-label="機票訂了沒">
        <button type="button" role="radio" aria-checked={booked} onClick={() => choose(true)}>
          已經訂好了
        </button>
        <button type="button" role="radio" aria-checked={!booked} onClick={() => choose(false)}>
          還沒訂
        </button>
      </div>

      {booked ? (
        <>
          <fieldset className="flight">
            <legend>
              <PlaneLanding aria-hidden /> 去程降落
            </legend>
            <div className="ts-row">
              <label>
                機場
                <select value={f.in ?? ''} onChange={(e) => setFlight({ in: e.target.value || undefined })}>
                  <option value="">選擇機場</option>
                  {INTL.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                降落時間
                <input type="time" value={f.land ?? ''} onChange={(e) => setFlight({ land: e.target.value || undefined })} />
              </label>
            </div>
            {f.land && (
              <p className="ts-calc">
                <span>
                  第一天大約 <b>{trip.arriveTime}</b> 開始玩
                </span>
                <small>入境、領行李約 1 小時，到市區約 {airportByCode(f.in)?.toCity ?? 60} 分，再到飯店放行李</small>
              </p>
            )}
          </fieldset>
          <fieldset className="flight">
            <legend>
              <PlaneTakeoff aria-hidden /> 回程起飛
            </legend>
            <div className="ts-row">
              <label>
                機場
                <select value={f.out ?? ''} onChange={(e) => setFlight({ out: e.target.value || undefined })}>
                  <option value="">選擇機場</option>
                  {INTL.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                起飛時間
                <input type="time" value={f.takeoff ?? ''} onChange={(e) => setFlight({ takeoff: e.target.value || undefined })} />
              </label>
            </div>
            {f.takeoff && (
              <p className="ts-calc">
                <span>
                  最後一天 <b>{trip.leaveTime}</b> 前要出發去機場
                </span>
                <small>國際線提早 2 小時到機場，市區過去約 {airportByCode(f.out)?.toCity ?? 60} 分</small>
              </p>
            )}
          </fieldset>
          <p className="hint">機票上寫的就是當地時間（日本比台灣快 1 小時），照填就好。去回可以是不同機場。</p>
        </>
      ) : (
        <>
          <div className="tip-card">
            <Lightbulb aria-hidden />
            <div>
              <b>挑機票的小訣竅</b>
              <p>去程選早上抵達、回程選傍晚起飛，等於多玩將近一天。先收集景點、看建議玩幾天，再決定機票也可以。</p>
            </div>
          </div>
          <p className="hint">還沒訂的話，先用「第一天 {trip.arriveTime} 開始玩、最後一天 {trip.leaveTime} 結束」估算，可以改：</p>
          <div className="ts-row">
            <label>
              第一天幾點開始玩
              <input type="time" value={trip.arriveTime} onChange={(e) => setTrip({ arriveTime: e.target.value || '14:00' })} />
            </label>
            <label>
              最後一天幾點結束
              <input type="time" value={trip.leaveTime} onChange={(e) => setTrip({ leaveTime: e.target.value || '12:00' })} />
            </label>
          </div>
          <label>
            <span>
              <Plane className="inline-ic" aria-hidden /> 想從哪個機場進出
            </span>
            <select value={trip.airport ?? ''} onChange={(e) => setTrip({ airport: e.target.value || undefined })}>
              <option value="">還不確定（依景點選最近的）</option>
              {INTL.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}

function How() {
  const { trip, setTrip } = useStore();
  const t = trip.transport ?? DEFAULT_TRANSPORT;
  const setT = (p: Partial<typeof t>) => setTrip({ transport: { ...t, ...p } });
  return (
    <div className="ts-body">
      <div className="field">
        <span>節奏</span>
        <div className="seg pace" role="radiogroup" aria-label="節奏">
          {(Object.keys(PACE) as Pace[]).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={trip.pace === p} onClick={() => setTrip({ pace: p })}>
              {PACE[p].label}
              <small>{PACE_NOTE[p]}</small>
            </button>
          ))}
        </div>
        <small className="hint">
          每天大約 {PACE[trip.pace].start}–{PACE[trip.pace].end}，會依這個控制每天的疲勞度。
        </small>
      </div>
      <div className="field">
        <span>幾個人</span>
        <Stepper value={t.people} min={1} max={8} unit="人" onChange={(people) => setT({ people })} />
        <small className="hint">計程車、租車的費用由大家分攤，人多時搭計程車常常跟電車差不多。</small>
      </div>
      <div className="field">
        <span>交通</span>
        <div className="seg pace" role="radiogroup" aria-label="交通方式偏好">
          {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={t.priority === p} onClick={() => setT({ priority: p })}>
              {PRIORITY_LABEL[p]}
              <small>{p === 'save' ? '多搭電車、多走路' : p === 'balance' ? '看情況搭計程車' : '能搭車就搭車'}</small>
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={t.taxi} onChange={(e) => setT({ taxi: e.target.checked })} />
          <span>可以搭計程車</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={t.car} onChange={(e) => setT({ car: e.target.checked })} />
          <span>可以租車自駕（台灣駕照要帶日文譯本）</span>
        </label>
      </div>
    </div>
  );
}
