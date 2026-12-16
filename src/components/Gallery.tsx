import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import type { Spot } from '../types';

/** 可以左右滑的照片；載入失敗的照片自動略過 */
export function Gallery({ s, className = '' }: { s: Spot; className?: string }) {
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [at, setAt] = useState(0);
  const [credit, setCredit] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const all = s.gallery?.length ? s.gallery : s.photo ? [s.photo] : [];
  const pics = all.filter((p) => !broken.has(p.src));
  if (!pics.length) return null;
  const cur = pics[Math.min(at, pics.length - 1)];
  const go = (d: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: el.clientWidth * Math.max(0, Math.min(pics.length - 1, at + d)), behavior: 'smooth' });
  };
  return (
    <figure className={`gallery ${className}`}>
      <div
        className="g-track"
        ref={track}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {pics.map((p, k) => (
          <img
            key={p.src}
            src={p.src}
            alt=""
            loading={k === 0 ? 'eager' : 'lazy'}
            decoding="async"
            style={p.pos ? { objectPosition: p.pos } : undefined}
            onError={() => setBroken(new Set(broken).add(p.src))}
          />
        ))}
      </div>
      {pics.length > 1 && (
        <>
          <button className="g-nav prev" aria-label="上一張" disabled={at === 0} onClick={() => go(-1)}>
            <ChevronLeft />
          </button>
          <button className="g-nav next" aria-label="下一張" disabled={at >= pics.length - 1} onClick={() => go(1)}>
            <ChevronRight />
          </button>
          <span className="g-count">
            {Math.min(at, pics.length - 1) + 1}/{pics.length}
          </span>
        </>
      )}
      {/* 作者和授權收成角落的小 i，點了才展開，不擋照片 */}
      <figcaption>
        <button className="g-credit" aria-label="照片來源" aria-expanded={credit} onClick={() => setCredit(!credit)}>
          <Info aria-hidden />
        </button>
        {credit && (
          <a href={cur.page} target="_blank" rel="noopener">
            照片：{cur.credit ?? (cur.page.includes('commons.wikimedia') ? '維基共享資源' : '維基百科')}
          </a>
        )}
      </figcaption>
    </figure>
  );
}
