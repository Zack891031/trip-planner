import { CalendarOff, Clock, Footprints, MapPin, Navigation, Sunrise, Ticket } from 'lucide-react';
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

export function Quotes({ s, articles }: { s: Spot; articles: Article[] }) {
  const title = (id: string) =>
    id === 'ai-nearby' ? 'AI 周邊推薦' : id === 'sample' ? '示範資料' : (articles.find((a) => a.id === id)?.title ?? '已刪除的文章');
  return (
    <div className="quotes">
      {s.mentions.map((m, i) => (
        <blockquote key={i}>
          <p>{m.quote}</p>
          <cite>{title(m.articleId)}</cite>
        </blockquote>
      ))}
    </div>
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
  return s.mentions.filter((m) => m.articleId !== 'ai-nearby' && m.articleId !== 'sample').length;
}
