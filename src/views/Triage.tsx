import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import type { Status } from '../types';
import { Facts, MapLink, Quotes, mentionCount } from '../components/SpotInfo';

export function Triage({ goList }: { goList: () => void }) {
  const { spots, articles, setStatus, undo, history } = useStore();
  const queue = spots
    .filter((s) => s.status === 'unsorted')
    .sort((a, b) => mentionCount(b) - mentionCount(a) || a.createdAt - b.createdAt);
  const cur = queue[0];
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const done = spots.length - queue.length;

  const decide = (st: Status) => {
    if (!cur) return;
    setDx(0);
    setStatus(cur.id, st);
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'ArrowRight') decide('must');
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') decide('maybe');
      else if (e.key === 'ArrowLeft') decide('skip');
      else if ((e.metaKey || e.ctrlKey) && e.key === 'z') undo();
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  if (!cur) {
    const must = spots.filter((s) => s.status === 'must').length;
    const maybe = spots.filter((s) => s.status === 'maybe').length;
    return (
      <section className="view triage">
        <div className="empty">
          {spots.length === 0 ? (
            <p>還沒有景點，先到「文章」貼上旅遊文章吧。</p>
          ) : (
            <>
              <h2>全部分類完成</h2>
              <p>
                必去 <b className="c-must">{must}</b> 個、可去 <b className="c-maybe">{maybe}</b> 個。
              </p>
              <div className="row center">
                <button className="primary" onClick={goList}>
                  看清單並找周邊推薦
                </button>
                {history.length > 0 && <button onClick={undo}>復原上一個</button>}
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  const n = mentionCount(cur);
  const hint = dx > 60 ? 'must' : dx < -60 ? 'skip' : null;

  return (
    <section className="view triage">
      <div className="progress">
        <div style={{ width: `${(done / spots.length) * 100}%` }} />
      </div>
      <p className="left">
        還剩 {queue.length} 個 · 已分類 {done} 個
      </p>
      <article
        className={`card${hint ? ' hint-' + hint : ''}`}
        style={{ transform: dx ? `translateX(${dx}px) rotate(${dx / 25}deg)` : undefined }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('a,button')) return;
          start.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const d = e.clientX - start.current.x;
          if (Math.abs(d) > 8 && Math.abs(d) > Math.abs(e.clientY - start.current.y)) setDx(d);
        }}
        onPointerUp={() => {
          start.current = null;
          if (dx > 100) decide('must');
          else if (dx < -100) decide('skip');
          else setDx(0);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDx(0);
        }}
      >
        <div className="card-top">
          <span className="cat">{cur.category}</span>
          <span className="where">
            {cur.city} · {cur.area}
          </span>
          {n > 1 && <span className="hot">{n} 篇文章推薦</span>}
          {cur.source === 'nearby' && <span className="hot ai">AI 周邊推薦</span>}
        </div>
        <h2>{cur.nameZh}</h2>
        <div className="ja">{cur.nameJa}</div>
        <p className="summary">{cur.summary}</p>
        <Facts s={cur} />
        <Quotes s={cur} articles={articles} />
        <MapLink s={cur} />
      </article>

      <div className="decide">
        <button className="d-skip" onClick={() => decide('skip')}>
          不去
        </button>
        <button className="d-maybe" onClick={() => decide('maybe')}>
          可去
        </button>
        <button className="d-must" onClick={() => decide('must')}>
          必去
        </button>
      </div>
      <p className="keys">
        左右滑動卡片，或用鍵盤 ← 不去 · ↓ 可去 · → 必去
        {history.length > 0 && (
          <button className="link" onClick={undo}>
            復原
          </button>
        )}
      </p>
    </section>
  );
}
