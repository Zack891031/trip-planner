import { useMemo } from 'react';
import { BedDouble, Plane, RotateCcw, ShoppingBag, Ticket, TrainFront, Utensils } from 'lucide-react';
import { useStore } from '../store';
import { useUI } from '../ui';
import type { BudgetPrefs, FoodLevel, HotelLevel, Spot } from '../types';
import { advise, type Airports } from '../plan/lodging';
import { DEFAULT_BUDGET, FOOD_HINT, FOOD_LABEL, HOTEL_HINT, HOTEL_LABEL, estimateBudget } from '../plan/budget';
import { dateLabel, type DayInfo } from '../plan/time';
import { yen } from '../plan/transport';

const ntd = (n: number) => `NT$${Math.round(n).toLocaleString('en-US')}`;

/** 一個數字輸入欄：空白 = 還沒填 */
function Amount({ value, onChange, label, prefix }: { value: number | null | undefined; onChange: (v: number | null) => void; label: string; prefix: string }) {
  return (
    <label className="amount">
      <span>{label}</span>
      <span className="amount-box">
        <span aria-hidden>{prefix}</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          step={100}
          placeholder="還沒填"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
        />
      </span>
    </label>
  );
}

/**
 * 預算：這趟每人大概要花多少（機票、住宿、交通、門票、餐飲、購物）。
 * 日圓的部分用設定裡的匯率換成台幣。
 */
export function Budget({ days, infos, airports, onStay }: { days: Spot[][]; infos: DayInfo[]; airports: Airports; onStay: () => void }) {
  const { trip, stays, settings, plan, setTrip, updateSpot } = useStore();
  const rail = useUI((s) => s.rail);
  const advice = useMemo(() => advise(days, airports), [days, airports, rail]);
  const suggested = advice ? (advice.split ?? advice.single[0]).nights : null;
  const b = useMemo(
    () => estimateBudget({ days, infos, trip, stays, suggested, airports, legModes: plan?.legModes }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [days, infos, trip, stays, suggested, airports, plan?.legModes, rail],
  );
  const prefs = trip.budget ?? DEFAULT_BUDGET;
  const setPrefs = (p: Partial<BudgetPrefs>) => setTrip({ budget: { ...prefs, ...p } });
  const rate = settings.jpyTwd || 0.21;
  const fromYen = (n: number) => n * rate;

  const cats = [
    { key: 'flight', name: '機票', Icon: Plane, twd: prefs.flightTwd ?? 0, yen: null, missing: !prefs.flightTwd },
    { key: 'hotel', name: '住宿', Icon: BedDouble, twd: fromYen(b.yen.hotel), yen: b.yen.hotel, missing: false },
    { key: 'transport', name: '交通', Icon: TrainFront, twd: fromYen(b.yen.transport), yen: b.yen.transport, missing: false },
    { key: 'ticket', name: '門票', Icon: Ticket, twd: fromYen(b.yen.ticket), yen: b.yen.ticket, missing: false },
    { key: 'food', name: '餐飲', Icon: Utensils, twd: fromYen(b.yen.food), yen: b.yen.food, missing: false },
    { key: 'shopping', name: '購物・其他', Icon: ShoppingBag, twd: prefs.shoppingTwd ?? 0, yen: null, missing: !prefs.shoppingTwd },
  ] as const;
  const total = cats.reduce((s, c) => s + c.twd, 0);
  const jpy = b.yen.hotel + b.yen.transport + b.yen.ticket + b.yen.food;
  const unknownTickets = b.tickets.filter((t) => t.yen === null).length;
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);

  return (
    <section className="budget">
      <div className="budget-hero">
        <p className="label">這趟每人大約</p>
        <p className="big-num">{ntd(total)}</p>
        <p className="sub">
          {b.people > 1 && (
            <>
              {b.people} 人合計 <b>{ntd(total * b.people)}</b>，
            </>
          )}
          在日本約花 {yen(jpy)}（每人）
        </p>
        {(prefs.flightTwd == null || unknownTickets > 0) && (
          <p className="hint">
            {[prefs.flightTwd == null && '還沒算機票', unknownTickets > 0 && `${unknownTickets} 個景點的門票不知道`].filter(Boolean).join('、')}
            ，在下面補上會更準。
          </p>
        )}
        <div
          className="seg-bar"
          role="img"
          aria-label={cats
            .filter((c) => c.twd > 0)
            .map((c) => `${c.name} ${ntd(c.twd)}（${share(c.twd)}%）`)
            .join('，')}
        >
          {cats.map((c, i) =>
            c.twd > 0 ? <span key={c.key} className={`seg b${i + 1}`} style={{ flexGrow: c.twd }} title={`${c.name} ${ntd(c.twd)}（${share(c.twd)}%）`} /> : null,
          )}
        </div>
      </div>

      <div className="budget-list">
        {cats.map((c, i) => (
          <details key={c.key} className="budget-cat">
            <summary>
              <span className={`swatch b${i + 1}`} aria-hidden />
              <c.Icon aria-hidden />
              <span className="bc-name">{c.name}</span>
              <span className="bc-amt">
                {c.missing ? <small>還沒填</small> : ntd(c.twd)}
                {c.yen !== null && c.yen > 0 && <small>{yen(c.yen)}</small>}
              </span>
              <span className="bc-share">{c.twd > 0 ? `${share(c.twd)}%` : ''}</span>
            </summary>
            <div className="bc-body">
              {c.key === 'flight' && (
                <>
                  <Amount label="每人來回機票（含稅）" prefix="NT$" value={prefs.flightTwd} onChange={(v) => setPrefs({ flightTwd: v })} />
                  <p className="hint">還沒買的話，先填大概的價格。</p>
                </>
              )}

              {c.key === 'hotel' && (
                <>
                  <div className="chips" role="group" aria-label="住宿等級">
                    {(Object.keys(HOTEL_LABEL) as HotelLevel[]).map((k) => (
                      <button key={k} className="chip" aria-pressed={prefs.hotel === k} onClick={() => setPrefs({ hotel: k })}>
                        {HOTEL_LABEL[k]}
                        <small>{HOTEL_HINT[k]}</small>
                      </button>
                    ))}
                  </div>
                  {b.nights.length === 0 ? (
                    <p className="hint">一天來回，不用住宿。</p>
                  ) : (
                    <ul className="bc-lines">
                      {b.nights.map((n) => (
                        <li key={n.night}>
                          <span>
                            {n.date ? dateLabel(n.date) : `第 ${n.night + 1} 晚`}
                            <small>
                              {n.stay ? n.stay.name : '住宿區還沒決定'}
                              {n.suggested && '（建議）'}
                              {n.tags.map((t) => (
                                <em key={t} className="tag">
                                  {t}
                                </em>
                              ))}
                            </small>
                          </span>
                          <span className="num">
                            {yen(n.perPerson)}
                            <small>一間 {yen(n.room)}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="hint">
                    {b.people} 人住 {b.rooms} 間，房價依住宿區和季節的大概行情（櫻花、紅葉、連假和週末會比較貴）。
                    {b.nights.some((n) => n.suggested) && (
                      <>
                        {' '}
                        還沒選的晚上用建議的住宿區估。{' '}
                        <button className="link" onClick={onStay}>
                          去選住宿
                        </button>
                      </>
                    )}
                  </p>
                </>
              )}

              {c.key === 'transport' && (
                <>
                  <ul className="bc-lines">
                    {b.transport.map((t) => (
                      <li key={t.day}>
                        <span>
                          第 {t.day + 1} 天
                          <small>
                            {[t.spots > 0 && `景點之間 ${yen(t.spots)}`, t.hotel > 0 && `住宿來回 ${yen(t.hotel)}`, t.airport > 0 && `機場 ${yen(t.airport)}`]
                              .filter(Boolean)
                              .join('、') || '走路就到'}
                          </small>
                          {t.pass && (
                            <small className="pass">
                              買「{t.pass.name}」{yen(t.pass.yen)}，比單買 {yen(t.pass.spend)} 省 {yen(t.pass.spend - t.pass.yen)}（已算進去）
                            </small>
                          )}
                        </span>
                        <span className="num">{yen(t.total)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="hint">
                    機場來回（{b.airports.arr.name}
                    {b.airports.dep.code !== b.airports.arr.code && `、${b.airports.dep.name}`}）約 {yen(b.airports.yen)}，用一般電車或巴士估。車票依路線距離估算，計程車、租車依人數平分；一日券是參考價格，出發前到官網確認。
                  </p>
                </>
              )}

              {c.key === 'ticket' && (
                <>
                  {b.tickets.length === 0 ? (
                    <p className="hint">行程裡沒有要門票的景點。</p>
                  ) : (
                    <ul className="bc-lines">
                      {b.tickets.map((t) => (
                        <li key={t.spot.id}>
                          <span>
                            {t.spot.nameZh}
                            {t.spot.ticket && <small>{t.spot.ticket}</small>}
                          </span>
                          {t.yen === null || t.mine ? (
                            <span className="num ticket-in">
                              <span className="amount-box">
                                <span aria-hidden>¥</span>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  step={100}
                                  aria-label={`${t.spot.nameZh}的門票（日圓）`}
                                  placeholder="多少？"
                                  value={t.spot.ticketYen ?? ''}
                                  onChange={(e) => updateSpot(t.spot.id, { ticketYen: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
                                />
                              </span>
                              {t.mine && (
                                <button className="icon" aria-label="改回介紹裡的價格" onClick={() => updateSpot(t.spot.id, { ticketYen: null })}>
                                  <RotateCcw />
                                </button>
                              )}
                            </span>
                          ) : (
                            <button className="num link" onClick={() => updateSpot(t.spot.id, { ticketYen: t.yen })} title="改價格">
                              {t.yen === 0 ? '免費' : yen(t.yen)}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="hint">價格來自景點介紹（有範圍的取最低）；點價格可以自己改。餐廳、市場、逛街算在餐飲和購物。</p>
                </>
              )}

              {c.key === 'food' && (
                <>
                  <div className="chips" role="group" aria-label="吃的預算">
                    {(Object.keys(FOOD_LABEL) as FoodLevel[]).map((k) => (
                      <button key={k} className="chip" aria-pressed={prefs.food === k} onClick={() => setPrefs({ food: k })}>
                        {FOOD_LABEL[k]}
                        <small>{FOOD_HINT[k]}</small>
                      </button>
                    ))}
                  </div>
                  <ul className="bc-lines">
                    {b.food.map((f) => (
                      <li key={f.day}>
                        <span>
                          第 {f.day + 1} 天<small>{f.meals}</small>
                        </span>
                        <span className="num">{yen(f.yen)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="hint">抵達日、回程日只算在日本吃得到的那幾餐。</p>
                </>
              )}

              {c.key === 'shopping' && (
                <>
                  <Amount label="每人購物、伴手禮、其他" prefix="NT$" value={prefs.shoppingTwd} onChange={(v) => setPrefs({ shoppingTwd: v })} />
                  <p className="hint">藥妝、伴手禮、網卡、保險之類的，大概抓一個數字就好。</p>
                </>
              )}
            </div>
          </details>
        ))}
      </div>

      <p className="hint budget-foot">
        都是估算：房價是區域與季節的大概行情，車票依距離估算，匯率 1 日圓 = {rate} 台幣（在設定裡改）。實際以訂房網站和官網為準。
      </p>
    </section>
  );
}
