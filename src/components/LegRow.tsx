import { useState } from 'react';
import { Bus, CarFront, CarTaxiFront, ChevronDown, Footprints, TrainFront } from 'lucide-react';
import { gmLeg } from '../maps';
import { dur } from '../plan/time';
import { MODE_LABEL, yen, type Leg, type LegOption, type Mode } from '../plan/transport';
import type { RailStep, RideStep } from '../plan/rail';
import type { Spot } from '../types';

export const MODE_ICON: Record<Mode, typeof TrainFront> = { walk: Footprints, transit: TrainFront, taxi: CarTaxiFront, car: CarFront };
export const GM_MODE: Record<Mode, 'walking' | 'transit' | 'driving'> = { walk: 'walking', transit: 'transit', taxi: 'driving', car: 'driving' };

/** 「約 ¥1,300–1,600」「¥230」「免費」 */
export function fareText(o: LegOption) {
  if (o.mode === 'walk') return '免費';
  if (o.mode === 'taxi') return `約 ${yen(o.yen)}–${o.yenHigh!.toLocaleString('en-US')}（每台）`;
  if (o.mode === 'car') return `油錢、停車約 ${yen(o.yen)}`;
  return `約 ${yen(o.yen)}（每人）`;
}

/** 時間軸上的簡短版本：「¥700–800」「¥200」 */
export const shortFare = (o: LegOption) => (o.mode === 'taxi' ? `${yen(o.yen)}–${o.yenHigh!.toLocaleString('en-US')}` : yen(o.yen));

/** 一行的路線摘要：「京阪本線 祇園四条→出町柳，再搭公車」 */
export function routeText(steps: RailStep[] | undefined): string {
  if (!steps) return '';
  const rides = steps.filter((s): s is RideStep => s.t === 'ride');
  if (!rides.length) return steps.some((s) => s.t === 'bus') ? '直達公車' : '';
  const parts = rides.map((r, i) => `${i ? '轉' : ''}${r.line} ${r.from}→${r.to}`);
  if (steps[0].t === 'bus') parts.unshift(`公車到${rides[0].from}`);
  if (steps[steps.length - 1].t === 'bus') parts.push('再搭公車');
  return parts.join('，');
}

const mins = (m: number) => dur(Math.max(1, Math.round(m)));

/** 一步一步的搭車方式（旅途中用）：走到哪一站、搭哪條線坐幾站、在哪轉車 */
export function RouteSteps({ steps }: { steps: RailStep[] }) {
  const rides = steps.filter((s): s is RideStep => s.t === 'ride');
  if (!rides.length)
    return (
      <ol className="route-steps">
        <li>
          <Bus aria-hidden />
          <span>搭直達公車，約 {mins(steps[0]?.minutes ?? 0)}（站牌和班次看導航）</span>
        </li>
      </ol>
    );
  return (
    <ol className="route-steps">
      {steps.map((s, i) => {
        if (s.t === 'ride')
          return (
            <li key={i} className="ride">
              <TrainFront aria-hidden />
              <span>
                <b>{s.line}</b>
                <span lang="ja">
                  {s.from} → {s.to}
                </span>
                <small>
                  坐 {s.stops} 站，約 {mins(s.minutes - s.wait)}
                </small>
              </span>
            </li>
          );
        if (s.minutes < 1) return null;
        const Icon = s.t === 'bus' ? Bus : Footprints;
        const how = s.t === 'bus' ? '搭公車約 ' : '走路 ';
        const next = steps.slice(i + 1).find((x): x is RideStep => x.t === 'ride');
        const text =
          i === 0 && next
            ? `${how}${mins(s.minutes)}到「${next.from}」站`
            : !next
              ? `下車後${how}${mins(s.minutes)}`
              : `${how}${mins(s.minutes)}轉到「${next.from}」站`;
        return (
          <li key={i}>
            <Icon aria-hidden />
            <span>{text}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** 兩站之間的交通：顯示目前的方式，點開可以換成走路、電車、計程車、自駕 */
export function LegRow({ leg, from, to, onPick }: { leg: Leg; from: Spot; to: Spot; onPick: (m: Mode | null) => void }) {
  const [open, setOpen] = useState(false);
  const Icon = MODE_ICON[leg.mode];
  return (
    <div className="tl-leg-wrap">
      <div className="tl-leg">
        <button className="leg-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon aria-hidden />
          <span>
            {MODE_LABEL[leg.mode]} {dur(leg.minutes)}
            {leg.mode !== 'walk' && <small>，{shortFare(leg)}</small>}
          </span>
          {leg.manual && <em className="leg-own">自選</em>}
          <ChevronDown aria-hidden className="chev" />
        </button>
        <a href={gmLeg(from, to, GM_MODE[leg.mode])} target="_blank" rel="noopener">
          路線
        </a>
      </div>
      {leg.mode === 'transit' && leg.steps && <p className="leg-route">{routeText(leg.steps)}</p>}
      {open && (
        <div className="leg-pick" role="radiogroup" aria-label={`${from.nameZh}到${to.nameZh}怎麼去`}>
          {leg.options.map((o) => {
            const I = MODE_ICON[o.mode];
            return (
              <button
                key={o.mode}
                role="radio"
                aria-checked={o.mode === leg.mode}
                onClick={() => {
                  onPick(o.mode === leg.recommended ? null : o.mode);
                  setOpen(false);
                }}
              >
                <I aria-hidden />
                <span className="lp-txt">
                  <b>{MODE_LABEL[o.mode]}</b>
                  <span className="lp-fare">{fareText(o)}</span>
                </span>
                <span className="lp-min">{dur(o.minutes)}</span>
                {o.mode === leg.recommended && <em>建議</em>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
