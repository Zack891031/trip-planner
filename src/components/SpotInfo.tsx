import { CalendarOff, Clock, Footprints, JapaneseYen, Lightbulb, MapPin, Navigation, Sparkle, Sunrise, Ticket } from 'lucide-react';
import type { Article, Spot } from '../types';
import { gmNavigate, gmPlace } from '../maps';

export function stayText(min: number) {
  return min >= 60 ? `${Math.round((min / 60) * 10) / 10} 小時` : `${min} 分鐘`;
}

export function Facts({ s }: { s: Spot }) {
  return (
    <ul className="facts">
      <li>
        <Clock aria-hidden />
        <span>停留約 {stayText(s.stayMinutes)}</span>
      </li>
      {s.ticket && (
        <li>
          <JapaneseYen aria-hidden />
          <span>{s.ticket}</span>
        </li>
      )}
      {s.reservation && (
        <li className="warn">
          <Ticket aria-hidden />
          <span>{s.reservation}</span>
        </li>
      )}
      {s.closedDays && (
        <li className="warn">
          <CalendarOff aria-hidden />
          <span>{s.closedDays}</span>
        </li>
      )}
      {s.bestTime && (
        <li>
          <Sunrise aria-hidden />
          <span>{s.bestTime}</span>
        </li>
      )}
      {s.nearOf && (
        <li>
          <Footprints aria-hidden />
          <span>
            {s.nearOf} 附近{s.walkMinutes ? `，約 ${s.walkMinutes} 分鐘` : ''}
          </span>
        </li>
      )}
    </ul>
  );
}

/** 看點：2~3 個具體亮點 */
export function Highlights({ s }: { s: Spot }) {
  if (!s.highlights?.length) return null;
  return (
    <ul className="highlights" aria-label="看點">
      {s.highlights.map((h) => (
        <li key={h}>
          <Sparkle aria-hidden />
          {h}
        </li>
      ))}
    </ul>
  );
}

/** 網友怎麼說：每篇文章作者的評價，附上原句 */
export function Quotes({ s, articles }: { s: Spot; articles: Article[] }) {
  const title = (id: string) =>
    id === 'ai-nearby' ? 'AI 周邊推薦' : id === 'ai-search' ? 'AI 搜尋' : id === 'shared' ? '一起用的人' : id === 'sample' ? '示範資料' : (articles.find((a) => a.id === id)?.title ?? '已刪除的文章');
  const list = s.mentions.filter((m) => m.take || m.quote);
  if (!list.length) return null;
  return (
    <section className="voices">
      <h4>{list.length > 1 ? `${list.length} 篇文章怎麼說` : '網友怎麼說'}</h4>
      {list.map((m, i) => (
        <blockquote key={i}>
          <p>{m.take || m.quote}</p>
          {m.take && m.quote && m.quote !== m.take && <q>{m.quote}</q>}
          <cite>{title(m.articleId)}</cite>
        </blockquote>
      ))}
    </section>
  );
}

/** 小撇步：怎麼去、從哪進、吃什麼 */
export function Tips({ s }: { s: Spot }) {
  if (!s.tips?.length) return null;
  return (
    <section className="tips-box">
      <h4>
        <Lightbulb aria-hidden />
        小撇步
      </h4>
      <ul>
        {s.tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}

/** 在 Google 地圖開啟、從目前位置搭車導航 */
export function MapActions({ s }: { s: Spot }) {
  return (
    <div className="gm">
      <a className="btn" href={gmPlace(s)} target="_blank" rel="noopener">
        <MapPin aria-hidden />
        Google 地圖
      </a>
      <a className="btn" href={gmNavigate(s, 'transit')} target="_blank" rel="noopener">
        <Navigation aria-hidden />
        導航
      </a>
    </div>
  );
}

export function mentionCount(s: Spot) {
  return s.mentions.filter((m) => m.articleId !== 'ai-nearby' && m.articleId !== 'ai-search' && m.articleId !== 'shared' && m.articleId !== 'sample').length;
}
