import { useMemo } from 'react';
import { useStore } from '../store';
import { capacity, halfDays } from '../plan/capacity';
import { openTrip } from '../ui';

/**
 * 天數容量條：必去、可去大約要幾天，跟這趟能玩幾天比。
 * 分類時就知道還塞不塞得下，不用等到排行程才發現。
 */
export function CapacityMeter() {
  const { spots, trip, setTrip } = useStore();
  const c = useMemo(() => capacity(spots, trip), [spots, trip]);
  if (!c.must && !c.maybe) return null;

  if (trip.daysTbd) {
    const all = c.must + c.maybe;
    return (
      <section className="cap" aria-label="大約要玩幾天">
        <p className="cap-line">
          必去約 <b>{halfDays(c.must)}</b> 天{c.maybe > 0.25 && <>，加上可去約 <b>{halfDays(all)}</b> 天</>}
        </p>
        <p className="cap-note">
          建議排 <b>{c.suggest} 天</b>（含抵達日和回程日，第一天、最後一天只能玩半天左右）
        </p>
        <div className="row">
          <button className="small primary" onClick={() => setTrip({ days: c.suggest, daysTbd: false })}>
            就玩 {c.suggest} 天
          </button>
          <button className="small" onClick={() => openTrip()}>
            自己設定
          </button>
        </div>
      </section>
    );
  }

  const scale = Math.max(c.available, c.must + c.maybe) * 1.04 || 1;
  const pct = (d: number) => `${(d / scale) * 100}%`;
  return (
    <section className={`cap${c.over ? ' over' : ''}`} aria-label="天數容量">
      <div className="cap-head">
        <span>
          <i className="dot s-must" />必去 {halfDays(c.must)} 天
        </span>
        {c.maybe > 0.25 && (
          <span>
            <i className="dot s-maybe" />可去 {halfDays(c.maybe)} 天
          </span>
        )}
        <span className="cap-avail">能玩約 {halfDays(c.available)} 天</span>
      </div>
      <div className="cap-bar" role="img" aria-label={`必去約 ${halfDays(c.must)} 天，可去約 ${halfDays(c.maybe)} 天，這趟能玩約 ${halfDays(c.available)} 天`}>
        <i className="cap-must" style={{ width: pct(c.must) }} />
        <i className="cap-maybe" style={{ width: pct(c.maybe) }} />
        <b className="cap-limit" style={{ left: pct(c.available) }} />
      </div>
      {c.over ? (
        <div className="cap-warn">
          <p>
            必去已經塞不下 {trip.days} 天了。建議玩 <b>{c.suggest} 天</b>，或把一些改成可去。
          </p>
          <button className="small" onClick={() => setTrip({ days: c.suggest })}>
            改成 {c.suggest} 天
          </button>
        </div>
      ) : (
        <p className="cap-note">{c.allFit ? '必去和可去都排得下。' : '必去排得下；可去會挑順路的排進去。'}</p>
      )}
    </section>
  );
}
