import type { Article, Spot } from '../types';
import { googleMapsUrl } from '../geo';

export function Facts({ s }: { s: Spot }) {
  const stay = s.stayMinutes >= 60 ? `${Math.round((s.stayMinutes / 60) * 10) / 10} 小時` : `${s.stayMinutes} 分鐘`;
  return (
    <ul className="facts">
      <li>
        <span>停留</span>約 {stay}
      </li>
      {s.reservation && (
        <li className="warn">
          <span>預約</span>
          {s.reservation}
        </li>
      )}
      {s.closedDays && (
        <li className="warn">
          <span>公休</span>
          {s.closedDays}
        </li>
      )}
      {s.bestTime && (
        <li>
          <span>建議</span>
          {s.bestTime}
        </li>
      )}
      {s.nearOf && (
        <li>
          <span>周邊</span>
          {s.nearOf} 附近{s.walkMinutes ? `，約 ${s.walkMinutes} 分鐘` : ''}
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
          「{m.quote}」<cite>— {title(m.articleId)}</cite>
        </blockquote>
      ))}
    </div>
  );
}

export function MapLink({ s }: { s: Spot }) {
  return (
    <a className="maplink" href={googleMapsUrl(s)} target="_blank" rel="noopener">
      Google 地圖
    </a>
  );
}

export function mentionCount(s: Spot) {
  return s.mentions.filter((m) => m.articleId !== 'ai-nearby' && m.articleId !== 'sample').length;
}
