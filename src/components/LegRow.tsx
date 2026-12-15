import { useState } from 'react';
import { CarFront, CarTaxiFront, ChevronDown, Footprints, TrainFront } from 'lucide-react';
import { gmLeg } from '../maps';
import { dur } from '../plan/time';
import { MODE_LABEL, yen, type Leg, type LegOption, type Mode } from '../plan/transport';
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
