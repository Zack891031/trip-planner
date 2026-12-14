import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleHelp, Undo2, X } from 'lucide-react';
import { useStore } from '../store';
import type { Status } from '../types';
import { Facts, Highlights, MapActions, Quotes, Tips, mentionCount } from '../components/SpotInfo';
import { Gallery } from '../components/Gallery';

export function Triage({ goList, goArticles }: { goList: () => void; goArticles: () => void }) {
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
        <div className="terminal">
          {spots.length === 0 ? (
            <>
              <h2>還沒有景點</h2>
              <p>先加入一篇旅遊文章，AI 會把裡面的景點排成卡片給你分類。</p>
              <button className="primary" onClick={goArticles}>
                加入文章
              </button>
            </>
          ) : (
            <>
              <h2>全部分好了</h2>
              <p className="tally">
                <span className="c-must">必去 {must}</span>
                <span className="c-maybe">可去 {maybe}</span>
              </p>
              <div className="row center">
                <button className="primary" onClick={goList}>
                  看清單、找周邊推薦
                </button>
                {history.length > 0 && (
                  <button onClick={undo}>
                    <Undo2 aria-hidden />
                    復原上一個
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  const n = mentionCount(cur);
  const lean = dx > 60 ? 'must' : dx < -60 ? 'skip' : null;

  return (
    <section className="view triage">
      <div className="sign-wrap">
        <article
          className={`sign${lean ? ' lean-' + lean : ''}`}
          style={{ transform: dx ? `translateX(${dx}px) rotate(${dx / 30}deg)` : undefined }}
          onPointerDown={(e) => {
            // 在照片上左右滑是換照片，不是分類
            if ((e.target as HTMLElement).closest('a,button,.g-track')) return;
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
          <Gallery s={cur} className="sign-photo" />
          <header className="sign-head">
            <span className="cat">{cur.category}</span>
            <span className="where">
              {cur.city} {cur.area}
            </span>
            {n > 1 && <span className="hot">{n} 篇推薦</span>}
            {cur.source === 'nearby' && <span className="hot ai">周邊推薦</span>}
          </header>
          <h2 className="sign-name">{cur.nameZh}</h2>
          <div className="sign-ja" lang="ja">
            {cur.nameJa}
          </div>
          {/* 站名牌的路線帶：左右兩端是「上一站 / 下一站」，也就是滑動方向 */}
          <div className="band" aria-hidden>
            <span className="num">
              {done + 1}
              <small>/{spots.length}</small>
            </span>
          </div>
          <div className="ends" aria-hidden>
            <span>
              <ChevronLeft />
              不去
            </span>
            <span>
              必去
              <ChevronRight />
            </span>
          </div>
          <div className="sign-body">
            <p className="summary">{cur.summary}</p>
            <Highlights s={cur} />
            <Quotes s={cur} articles={articles} />
            <Tips s={cur} />
            <Facts s={cur} />
            <MapActions s={cur} />
          </div>
        </article>
      </div>

      <div className="decide">
        <button className="d-skip" onClick={() => decide('skip')}>
          <X aria-hidden />
          不去
        </button>
        <button className="d-maybe" onClick={() => decide('maybe')}>
          <CircleHelp aria-hidden />
          可去
        </button>
        <button className="d-must" onClick={() => decide('must')}>
          <Check aria-hidden />
          必去
        </button>
      </div>
      <p className="keys">
        左右滑動卡片也可以；鍵盤用 ← ↓ →
        {history.length > 0 && (
          <button className="link" onClick={undo}>
            <Undo2 aria-hidden />
            復原
          </button>
        )}
      </p>
    </section>
  );
}
