import { useMemo } from 'react';
import { BedDouble, Check, ExternalLink, MapPin, Plane, TrainFront } from 'lucide-react';
import { useStore } from '../store';
import type { Spot } from '../types';
import type { Stay } from '../plan/hubs';
import { advise, nightCost, segments, type Airports, type Suggestion } from '../plan/lodging';
import { openTrip, useUI } from '../ui';
import { dateLabel, dur, type DayInfo } from '../plan/time';

const iso = (d: Date) => d.toLocaleDateString('sv');

function bookingUrl(s: Stay, checkin: Date | null, checkout: Date | null) {
  const q = new URLSearchParams({ ss: s.search });
  if (checkin && checkout) {
    q.set('checkin', iso(checkin));
    q.set('checkout', iso(checkout));
  }
  return `https://www.booking.com/searchresults.html?${q}`;
}
const gmHotels = (s: Stay) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.search} ホテル`)}`;

const nightsLabel = (from: number, to: number) => (from === to ? `第 ${from + 1} 晚` : `第 ${from + 1}～${to + 1} 晚`);
const same = (a: (Stay | null)[], b: Stay[]) => a.length === b.length && b.every((s, n) => a[n]?.id === s.id);

export function Lodging({ days, infos, airports }: { days: Spot[][]; infos: DayInfo[]; airports: Airports & { auto: boolean } }) {
  const { stays, setStays, setStayNight } = useStore();
  const rail = useUI((s) => s.rail);
  const advice = useMemo(() => advise(days, airports), [days, airports, rail]);
  const nights = days.length - 1;

  if (nights < 1) return <p className="empty">一天來回，不用住宿。</p>;
  if (!advice) return <p className="empty">先在「每日行程」排好景點，才能依行程建議住宿。</p>;

  const mine = Array.from({ length: nights }, (_, n) => stays[n] ?? null);
  const cands = advice.candidates;
  const best = advice.split ?? advice.single[0];
  const alt = advice.split ? advice.single[0] : null;

  /** 一個住宿方案：每段住哪、為什麼、訂房連結 */
  const option = (s: Suggestion, title: string, note: string) => {
    const segs = segments(s.nights);
    const used = same(mine, s.nights);
    return (
      <article className="stay-opt" key={title}>
        <header>
          <h3>{title}</h3>
          <p>{note}</p>
        </header>
        <ol className="stay-segs">
          {segs.map(({ stay, from, to }) => (
            <li key={from}>
              <div className="seg-when">
                <b>{nightsLabel(from, to)}</b>
                {infos[from]?.date && (
                  <small>
                    {dateLabel(infos[from].date!)} 入住
                  </small>
                )}
              </div>
              <StayCard s={stay!} checkin={infos[from]?.date ?? null} checkout={infos[to + 1]?.date ?? null} />
            </li>
          ))}
        </ol>
        <button className={used ? '' : 'primary'} disabled={used} onClick={() => setStays(s.nights)}>
          {used ? <Check aria-hidden /> : <BedDouble aria-hidden />}
          {used ? '已採用' : '採用這個安排'}
        </button>
      </article>
    );
  };

  return (
    <section className="view lodging">
      <div className="panel">
        <h2>住哪裡比較順</h2>
        <p className="hint">
          依每天第一站和最後一站，估算往返住宿的時間。第一晚含機場到住宿，回程日沒排景點的話含住宿到機場。換飯店會算進搬行李的時間，真的比較省才會建議。
        </p>
        <p className="ap">
          <Plane aria-hidden />
          <span>
            {airports.arr.code === airports.dep.code ? `${airports.arr.name}進出` : `${airports.arr.name}進、${airports.dep.name}出`}
            {airports.auto && <small>（還沒訂機票，先用離景點最近的機場）</small>}
          </span>
          <button className="link" onClick={() => openTrip()}>
            {airports.auto ? '填機票' : '改'}
          </button>
        </p>
      </div>

      {option(
        best,
        advice.split ? `換 ${advice.split.switches} 次飯店最順` : `全程住${best.nights[0].name}`,
        advice.split
          ? `整趟往返住宿約 ${dur(best.travel)}（含機場），比全程住${alt!.nights[0].name}少 ${dur(alt!.travel - best.travel)}；換飯店那天要多留時間整理、搬行李`
          : `整趟往返住宿約 ${dur(best.travel)}（含機場），不用換飯店`,
      )}
      {alt && option(alt, `不想換飯店：全程住${alt.nights[0].name}`, `整趟往返住宿約 ${dur(alt.travel)}（含機場），行李只要整理一次`)}

      {advice.single.length > 1 && (
        <div className="panel">
          <h2>其他住宿區域</h2>
          <ul className="stay-alts">
            {advice.single.slice(1).map((s) => (
              <li key={s.nights[0].id}>
                <div>
                  <b>{s.nights[0].name}</b>
                  <small>
                    整趟約 {dur(s.travel)}
                    {s.travel > best.travel && `，多 ${dur(s.travel - best.travel)}`}
                  </small>
                </div>
                <button className="small" disabled={same(mine, s.nights)} onClick={() => setStays(s.nights)}>
                  {same(mine, s.nights) ? '已採用' : '全程住這'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel">
        <h2>每晚住哪</h2>
        <p className="hint">可以一晚一晚自己選，每天行程的結尾會顯示回住宿要多久。</p>
        <ul className="nights">
          {mine.map((s, n) => (
            <li key={n}>
              <span className="n-when">
                <b>第 {n + 1} 晚</b>
                {infos[n]?.date && <small>{dateLabel(infos[n].date!)}</small>}
              </span>
              <select
                aria-label={`第 ${n + 1} 晚住哪`}
                value={s?.id ?? ''}
                onChange={(e) => setStayNight(n, cands.find((c) => c.id === e.target.value) ?? null)}
              >
                <option value="">還沒決定</option>
                {/* 之前選的區域可能已經不在候選裡（行程改過），仍然保留 */}
                {s && !cands.some((c) => c.id === s.id) && <option value={s.id}>{s.name}</option>}
                {cands.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className="n-min">{s ? `${dur(nightCost(s, n, days, advice.airports))}` : ''}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="panel tips">
        <h2>訂房小提醒</h2>
        <ul>
          <li>選離車站走路 5 分鐘內的飯店，每天出門、回來都省很多力氣。</li>
          <li>換飯店那天，可以早上先把行李寄放到新飯店，或用宅配把行李送過去，白天不用拖著走。</li>
          <li>日本的飯店房間通常比較小，兩個人帶兩個大行李箱的話，看一下房間坪數。</li>
          <li>熱門季節（櫻花、紅葉、連假）建議 2~3 個月前訂，選可以免費取消的方案。</li>
        </ul>
      </div>
    </section>
  );
}

function StayCard({ s, checkin, checkout }: { s: Stay; checkin: Date | null; checkout: Date | null }) {
  return (
    <div className="stay-card">
      <h4>
        <MapPin aria-hidden />
        {s.name}
      </h4>
      {s.dynamic && <p className="hint">這幾天的景點附近沒有整理好的住宿區域，建議住在景點附近，或附近的大車站。</p>}
      {s.pros && (
        <p className="pro">
          <TrainFront aria-hidden />
          {s.pros}
        </p>
      )}
      {s.cons && <p className="con">要注意：{s.cons}</p>}
      <div className="row">
        <a className="btn small" href={gmHotels(s)} target="_blank" rel="noopener">
          <MapPin aria-hidden />
          Google 地圖找飯店
        </a>
        <a className="btn small" href={bookingUrl(s, checkin, checkout)} target="_blank" rel="noopener">
          <ExternalLink aria-hidden />
          Booking.com 查空房
        </a>
      </div>
    </div>
  );
}
