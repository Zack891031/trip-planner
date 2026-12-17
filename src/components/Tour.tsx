import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Compass } from 'lucide-react';
import { TOUR, endTour } from '../tour';
import { currentRoute, go, useUI } from '../ui';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}
const PAD = 8;
const same = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

/** 找畫面上看得到的第一個目標 */
function findTarget(sels: string[] | undefined) {
  for (const sel of sels ?? []) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4 && getComputedStyle(el).visibility !== 'hidden') return el;
  }
  return null;
}

/** 第一次使用的導覽：暗下來的畫面上挖一個洞框住要介紹的東西，說明卡放在旁邊 */
export function Tour() {
  const i = useUI((s) => s.tourStep) ?? 0;
  const step = TOUR[i];
  const last = i === TOUR.length - 1;
  const [rect, setRect] = useState<Rect | null>(null);
  const [view, setView] = useState({ W: innerWidth, H: innerHeight });
  const card = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(220);

  const to = useCallback((n: number) => {
    if (n < 0) return;
    if (n >= TOUR.length) return endTour();
    useUI.setState({ tourStep: n });
  }, []);

  // 換步驟：先換頁，等目標出現後捲到看得到的地方（探索頁是點進去才載入的，最多等 2.5 秒）
  useEffect(() => {
    if (step.route && currentRoute() !== step.route) go(step.route);
    if (!step.target) return;
    let raf = 0;
    const until = performance.now() + 2500;
    const look = () => {
      const t = findTarget(step.target);
      if (t) {
        const r = t.getBoundingClientRect();
        // 在畫面外、或被說明卡擋住的位置：捲到中間
        if (r.top < 70 || r.bottom > innerHeight - 200) t.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else if (performance.now() < until) raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  // 一直量目標的位置（捲動、動畫、畫面轉向都跟得上）；畫面重畫換了新的元素就重新找
  useEffect(() => {
    let raf = 0;
    let el: HTMLElement | null = null;
    const tick = () => {
      if (step.target && !el?.isConnected) el = findTarget(step.target);
      const W = innerWidth;
      const H = innerHeight;
      setView((v) => (v.W === W && v.H === H ? v : { W, H }));
      let next: Rect | null = null;
      if (el?.isConnected) {
        const r = el.getBoundingClientRect();
        // 很大的目標（整頁）只框看得到的部分
        const top = Math.max(r.top, 8);
        const bottom = Math.min(r.bottom, H - 8);
        if (bottom - top > 4) next = { top, left: Math.max(r.left, 6), width: Math.min(r.right, W - 6) - Math.max(r.left, 6), height: bottom - top };
      }
      setRect((p) => (same(p, next) ? p : next));
      const ch = card.current?.offsetHeight;
      if (ch) setCardH((h) => (h === ch ? h : ch));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  // 鍵盤：左右鍵換步驟，Esc 結束
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'Enter') to(i + 1);
      else if (e.key === 'ArrowLeft') to(i - 1);
      else if (e.key === 'Escape') endTour();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [i, to]);

  useEffect(() => {
    card.current?.focus({ preventScroll: true });
  }, [i]);

  // 在說明卡上左右滑也能換步驟
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const { W, H } = view;
  const cw = Math.min(360, W - 24);
  let top: number;
  if (!rect) top = (H - cardH) / 2;
  else {
    const below = rect.top + rect.height + PAD + 14;
    const above = rect.top - PAD - 14 - cardH;
    top = below + cardH < H - 12 ? below : above > 12 ? above : H - cardH - 16;
  }
  const hole = rect
    ? { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }
    : { top: H / 2, left: W / 2, width: 0, height: 0 };

  return createPortal(
    <div className="tour" role="presentation">
      <div className={`tour-hole${rect ? '' : ' none'}`} style={hole} aria-hidden />
      <div
        key={i}
        ref={card}
        className={`tour-card${rect ? '' : ' center'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        style={{ top: Math.max(12, top), left: (W - cw) / 2, width: cw }}
        onTouchStart={(e) => (swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s) return;
          const dx = e.changedTouches[0].clientX - s.x;
          const dy = e.changedTouches[0].clientY - s.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) to(dx < 0 ? i + 1 : i - 1);
        }}
      >
        <header className="tour-top">
          <span className="tour-kicker">{step.kicker}</span>
          {!last && (
            <button className="tour-skip" onClick={endTour}>
              略過
            </button>
          )}
        </header>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <footer className="tour-foot">
          <div className="tour-dots" aria-label={`第 ${i + 1} 步，共 ${TOUR.length} 步`}>
            {TOUR.map((_, k) => (
              <button key={k} className={k === i ? 'on' : k < i ? 'past' : ''} aria-label={`跳到第 ${k + 1} 步`} onClick={() => to(k)} />
            ))}
          </div>
          <div className="tour-nav">
            {i > 0 && (
              <button className="tour-prev" aria-label="上一步" onClick={() => to(i - 1)}>
                <ArrowLeft aria-hidden />
              </button>
            )}
            <button className="tour-next" onClick={() => to(i + 1)}>
              {last ? (
                <>
                  <Compass aria-hidden />
                  開始探索
                </>
              ) : (
                <>
                  {i === 0 ? '開始' : '下一步'}
                  <ArrowRight aria-hidden />
                </>
              )}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
