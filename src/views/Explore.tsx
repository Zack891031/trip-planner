import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, ChevronLeft, Heart, Search, X } from 'lucide-react';
import MAP from '../explore/japan-map.json';
import { REGIONS, mapXY, proj, regionById, cityById, type ExCity, type ExRegion, type ExSpot } from '../explore/data';
import { Doodles, ExIcon } from '../explore/icons';
import { bigger, useCommonsPhotos, useWikiPhotos, type CommonsQuery } from '../explore/photos';
import SEARCH from '../explore/search.json';
import { curated } from '../explore/curated';
import { useStore, isSamePlace } from '../store';
import { findGallery, type Photo } from '../photos';
import { go, openTrip, toast, useUI } from '../ui';
import { cityOf, spotToEx } from '../explore/where';
import { refreshShared, sharedToSpot, useShared, type SharedPlace } from '../shared';
import { ExploreSearch, type Hit } from '../explore/Search';
import { goPlan } from '../actions';
import { dayInfos } from '../plan/time';
import { Facts, Highlights, MapActions, Tips } from '../components/SpotInfo';
import { Gallery } from '../components/Gallery';
import type { Spot, Status } from '../types';

/*
 * 探索日本：日本全圖 → 地方 → 城市 → 景點。
 * 地圖用 SVG 的 viewBox 移動和縮放（向量重畫，不用 CSS 放大整張圖：iPhone 放太大的圖層會畫不出來）。
 */

type Level = { region?: string; city?: string };
type Base = Omit<Spot, 'id' | 'createdAt' | 'status'>;
/** 不是內建的景點介紹（自己收藏的、大家收藏的、搜尋到的） */
type Extra = { sp: ExSpot; city: Pick<ExCity, 'name'>; region?: ExRegion; pics: Photo[]; base: Base };
type Cam = { cx: number; cy: number; w: number };
/** 下方面板的高度：只露一點（看地圖）、一半、全開（看清單） */
type Snap = 'peek' | 'half' | 'full';
const SNAPS: Snap[] = ['peek', 'half', 'full'];
/** 畫面上的方框：左、上、右、下 */
type Box = [number, number, number, number];

const BLOB = [
  '58% 42% 55% 45% / 50% 58% 42% 50%',
  '45% 55% 42% 58% / 56% 44% 56% 44%',
  '52% 48% 60% 40% / 44% 54% 46% 56%',
  '40% 60% 50% 50% / 52% 46% 54% 48%',
];
const FILL: Record<string, string> = {
  hokkaido: '#e3ecea',
  tohoku: '#e6ebd9',
  kanto: '#f2e9d8',
  chubu: '#ebe7d8',
  kansai: '#f3dfd2',
  chugoku: '#f1ead4',
  shikoku: '#dfebe4',
  kyushu: '#f1e2da',
  okinawa: '#deebec',
};
const COAST = Object.values(MAP.regions).join(' ');
const [VX, VY, VW, VH] = MAP.viewBox;
const FUJI = proj(138.73, 35.36);
// 日本全圖上的小裝飾（地圖座標）
const WAVES: [number, number][] = [
  [443, 644],
  [343, 700],
  [506, 519],
  [160, 44],
  [249, 83],
  [204, 705],
];
const DECOR: { id: string; x: number; y: number; w: number; h: number }[] = [
  { id: 'dc-tree', x: 521, y: 89, w: 22, h: 22 },
  { id: 'dc-bird', x: 415, y: -17, w: 30, h: 14 },
  { id: 'dc-bird', x: 479, y: 708, w: 22, h: 10 },
  { id: 'dc-cloud', x: 190, y: -53, w: 56, h: 22 },
];

/** 城市直排標題的字級：名字越長字越小 */
const longest = (name: string) => Math.max(...name.split('・').map((x) => x.length));
const titleSize = (name: string) => (longest(name) <= 3 ? 38 : longest(name) <= 4 ? 32 : 28);

/** 換頁再回來時停在原本的地方 */
let lastLevel: Level = {};

const nextMonth = () => ((new Date().getMonth() + 1) % 12) + 1;

/** 內建景點 → App 的景點資料 */
function toSpot(sp: ExSpot, city: Pick<ExCity, 'name'>, photo: Photo | null | undefined): Base {
  return {
    nameZh: sp.zh,
    nameJa: sp.ja,
    city: city.name,
    area: city.name,
    category: sp.cat,
    summary: sp.summary,
    highlights: sp.hl,
    tips: sp.tips,
    ticket: sp.ticket ?? null,
    stayMinutes: sp.stay,
    reservation: sp.reserve ?? null,
    closedDays: sp.closed ?? null,
    bestTime: sp.best ?? null,
    openHours: sp.hours ?? null,
    lat: sp.lat,
    lng: sp.lng,
    geo: 'verified',
    geoChecked: true,
    mentions: [],
    source: 'explore',
    photo: photo === undefined ? undefined : photo,
  };
}

/** 這個內建景點在清單裡的樣子（可能是之前從文章加的同一個地方） */
const findMine = (spots: Spot[], sp: ExSpot) => spots.find((s) => isSamePlace(s, { nameJa: sp.ja, nameZh: sp.zh, lat: sp.lat, lng: sp.lng }));

/** 設定這個景點的分類；null = 拿掉（從探索加的、還沒排進行程就直接刪掉） */
function setExplore(
  sp: ExSpot,
  city: Pick<ExCity, 'name'>,
  region: Pick<ExRegion, 'trip'> | undefined,
  status: Status | null,
  photo: Photo | null | undefined,
  base?: Base,
) {
  const st = useStore.getState();
  const mine = findMine(st.spots, sp);
  const prev = mine ? { ...mine } : null;
  const inPlan = (id: string) => !!st.plan?.days.some((d) => d.includes(id));
  let id = mine?.id;
  if (status) {
    id = st.addExplore(base ?? toSpot(sp, city, photo), status);
    if (!st.trip.region && region) st.setTrip({ region: region.trip });
  } else if (mine) {
    if ((mine.source === 'explore' || mine.source === 'search') && !inPlan(mine.id)) st.removeSpot(mine.id);
    else st.setStatus(mine.id, 'skip');
  }
  const undo = () => {
    const s = useStore.getState();
    if (!prev) {
      if (id) s.removeSpot(id);
    } else if (s.spots.some((x) => x.id === prev.id)) s.setStatus(prev.id, prev.status);
    else useStore.setState({ spots: [...s.spots, prev] });
  };
  const label =
    status === 'must' ? `加入必去：${sp.zh}` : status === 'maybe' ? `加入可去：${sp.zh}` : status === 'skip' ? `不去：${sp.zh}` : `拿掉了：${sp.zh}`;
  // 還沒建立旅行：第一次收藏時提醒設定日期（之後才能排行程）
  if (status && !useStore.getState().trip.setup) toast(label, 'ok', { label: '設定日期', run: () => openTrip('setup') });
  else toast(label, 'ok', { label: '復原', run: undo });
}

export default function Explore() {
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ W: 390, H: 760 });
  const [lv, setLv] = useState<Level>(lastLevel);
  const [snap, setSnap] = useState<Snap>('half');
  // 瀏海、動態島的高度（env(safe-area-inset-top)）
  const satProbe = useRef<HTMLDivElement>(null);
  const [sat, setSat] = useState(0);
  // 畫面上固定的按鈕和標題（返回、地名），地圖標籤要避開
  const [avoid, setAvoid] = useState<Box[] | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const dragH = useRef<number | null>(null);
  /** 景點介紹：內建景點的 id，或其他景點 */
  const [detail, setDetail] = useState<string | Extra | null>(null);
  const [searching, setSearching] = useState(false);
  const [allShared, setAllShared] = useState(false);
  const [catPick, setCatPick] = useState<string | null>(null);
  const server = useUI((s) => s.server);
  const shared = useShared((s) => s.places);
  useEffect(() => {
    refreshShared();
  }, [server]);
  const trip = useStore((s) => s.trip);
  const spots = useStore((s) => s.spots);
  const first = dayInfos(trip)[0]?.date;
  const [month, setMonth] = useState(() => (first ? first.getMonth() + 1 : nextMonth()));
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    lastLevel = lv;
  }, [lv]);

  // 舞台大小（手機全螢幕、電腦是中間一欄）
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const on = () => {
      setSize({ W: el.clientWidth || 390, H: el.clientHeight || 760 });
      setSat(satProbe.current?.offsetHeight ?? 0);
    };
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const region = lv.region ? regionById(lv.region) : undefined;
  const city = lv.city ? cityById(lv.city) : undefined;
  const level: 'japan' | 'region' | 'city' = city ? 'city' : region ? 'region' : 'japan';
  const { W, H } = size;
  const halfH = Math.round(
    level === 'japan' ? 168 : level === 'region' ? (region?.cities.length ? H * (H < 640 ? 0.42 : 0.46) : Math.min(300, H * 0.42)) : H * 0.6,
  );
  // 地方、城市的面板可以上下拉：往上拉清單變全頁；地方頁往下拉只看地圖
  const canSnap = level !== 'japan';
  // 城市頁不能往下拉（地圖沒有更多東西可看，照片也會被壓扁），最低就是一半
  const low = level === 'city' ? 1 : 0;
  const peekH = Math.min(150, halfH);
  // 全開時頂端留一條，返回鍵還按得到
  const fullH = Math.max(halfH, H - sat - 72);
  const sheetH = !canSnap ? halfH : snap === 'peek' && !low ? peekH : snap === 'full' ? fullH : halfH;
  // 地圖、標籤照「沒全開」的面板高度排（全開時地圖被蓋住，不用重排）
  const mapH = snap === 'full' ? halfH : sheetH;
  // 拖拉的事件處理讀這裡（不用每次重新掛事件）
  const live = useRef({ snap, sheetH, stops: [peekH, halfH, fullH], canSnap, low });
  useLayoutEffect(() => {
    live.current = { snap, sheetH, stops: [peekH, halfH, fullH], canSnap, low };
  }, [snap, sheetH, peekH, halfH, fullH, canSnap, low]);

  // 鏡頭：地圖座標 (x, y) 放在畫面 (sx, sy)，每單位 sc 像素
  const target = useMemo(() => {
    const at = (x: number, y: number, sc: number, sx: number, sy: number): Cam & { sc: number } => {
      const w = W / sc;
      return { cx: x - sx / sc + w / 2, cy: y - sy / sc + H / sc / 2, w, sc };
    };
    if (level === 'japan') {
      // 四周留邊，整張日本都在畫面裡（不貼著螢幕邊緣）
      const sc = Math.min((W - 44) / VW, (H - mapH - sat - 96) / VH);
      const free = H - mapH - VH * sc;
      const top = free > 200 ? free / 2 + 30 : Math.max(sat + 40, Math.min(sat + 100, free - 20));
      return at(VX, VY, sc, (W - VW * sc) / 2, top);
    }
    if (level === 'region' && region && region.cities.length) {
      const pts = region.cities.map((c) => mapXY(c.lng, c.lat));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      // 右上角是地名標題，城市放在左邊一點、標題下方的空間
      const top = sat + 88;
      // 下緣多留一點，最下面的城市標籤可以放在點的下方
      const bottom = H - mapH - 66;
      const [l, r] = [70, W - 130];
      const sc = Math.min(7, (r - l) / Math.max(1, x1 - x0), (bottom - top) / Math.max(1, y1 - y0));
      return at((x0 + x1) / 2, (y0 + y1) / 2, sc, (l + r) / 2, (top + bottom) / 2);
    }
    if (level === 'region' && region) return at(region.at[0], region.at[1], 2.2, W / 2, (H - mapH) / 2 + 30);
    const p = mapXY(city!.lng, city!.lat);
    // 城市點放在直排標題下面（名字長的標題比較長）
    const titleEnd = sat + 80 + longest(city!.name) * titleSize(city!.name) * 1.2;
    return at(p[0], p[1], 7, 60, Math.min(Math.max(222, titleEnd + 36), H - mapH - 24));
  }, [level, region, city, W, H, mapH, sat]);

  // 換層的時候平滑移動；只改大小時直接跳過去
  const cam = useRef<Cam | null>(null);
  const lastKey = useRef('');
  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const apply = (c: Cam) => {
      const h = (c.w * H) / W;
      el.setAttribute('viewBox', `${(c.cx - c.w / 2).toFixed(3)} ${(c.cy - h / 2).toFixed(3)} ${c.w.toFixed(3)} ${h.toFixed(3)}`);
    };
    const key = `${lv.region}/${lv.city}/${snap === 'peek'}`;
    const from = cam.current;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!from || key === lastKey.current || reduce) {
      lastKey.current = key;
      cam.current = target;
      apply(target);
      setMoving(false);
      return;
    }
    lastKey.current = key;
    setMoving(true);
    let raf = 0;
    let t0 = 0;
    const step = (now: number) => {
      if (!t0) t0 = now;
      const t = Math.min(1, (now - t0) / 750);
      const e = 1 - Math.pow(1 - t, 3);
      const c: Cam =
        t >= 1
          ? target
          : {
              cx: from.cx + (target.cx - from.cx) * e,
              cy: from.cy + (target.cy - from.cy) * e,
              w: Math.exp(Math.log(from.w) + (Math.log(target.w) - Math.log(from.w)) * e),
            };
      cam.current = c;
      apply(c);
      if (t < 1) raf = requestAnimationFrame(step);
      else setMoving(false);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, lv.region, lv.city, snap, W, H]);

  // 量返回鍵、地名標題實際在畫面上的位置（有瀏海時會往下），標籤才不會壓到
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const o = el.getBoundingClientRect();
    const boxes = [...el.querySelectorAll('.ex-back, .ex-find, .ex-place, .ex-title, .ex-city-title')].map((n): Box => {
      const r = n.getBoundingClientRect();
      return [Math.round(r.left - o.left - 6), Math.round(r.top - o.top - 6), Math.round(r.right - o.left + 6), Math.round(r.bottom - o.top + 6)];
    });
    setAvoid((prev) => (JSON.stringify(prev) === JSON.stringify(boxes) ? prev : boxes));
  }, [level, lv.region, lv.city, W, H, sat]);

  // 拉面板：還沒全開時上下滑都是拉面板；全開時清單捲到最上面再往下拉，才收起來
  useEffect(() => {
    const el = sheet.current;
    const scroller = el?.querySelector<HTMLElement>('.ex-scroll');
    if (!el || !scroller) return;
    let st: { x: number; y: number; h: number; mode: '' | 'drag' | 'scroll'; lastY: number; lastT: number; v: number } | null = null;
    const down = (e: TouchEvent) => {
      if (!live.current.canSnap || e.touches.length !== 1) {
        st = null;
        return;
      }
      const t = e.touches[0];
      st = { x: t.clientX, y: t.clientY, h: live.current.sheetH, mode: '', lastY: t.clientY, lastT: e.timeStamp, v: 0 };
    };
    const move = (e: TouchEvent) => {
      if (!st) return;
      const t = e.touches[0];
      const dy = t.clientY - st.y;
      if (!st.mode) {
        if (Math.abs(dy) < 6 && Math.abs(t.clientX - st.x) < 6) return;
        const vertical = Math.abs(dy) > Math.abs(t.clientX - st.x);
        const full = live.current.snap === 'full';
        st.mode = vertical && (!full || (dy > 0 && scroller.scrollTop <= 0)) ? 'drag' : 'scroll';
        if (st.mode === 'drag') el.classList.add('dragging');
      }
      if (st.mode !== 'drag') return;
      e.preventDefault();
      const lo = live.current.stops[live.current.low];
      const hi = live.current.stops[2];
      let h = st.h - dy;
      // 超過最高、最低的地方會變重，像橡皮筋
      if (h > hi) h = hi + (h - hi) * 0.2;
      if (h < lo) h = lo - (lo - h) * 0.2;
      dragH.current = h;
      el.style.height = `${h}px`;
      const dt = e.timeStamp - st.lastT;
      if (dt > 0) st.v = ((t.clientY - st.lastY) / dt) * 0.7 + st.v * 0.3;
      st.lastY = t.clientY;
      st.lastT = e.timeStamp;
    };
    const up = () => {
      if (st?.mode === 'drag') {
        const hs = live.current.stops;
        const h = dragH.current ?? st.h;
        const cur = SNAPS.indexOf(live.current.snap);
        // 快速滑一下：往那個方向走一格；慢慢拉：停在最近的高度
        const low = live.current.low;
        const i =
          Math.abs(st.v) > 0.35
            ? st.v < 0
              ? Math.min(2, cur + 1)
              : Math.max(low, cur - 1)
            : hs.reduce((b, x, k) => (k >= low && Math.abs(x - h) < Math.abs(hs[b] - h) ? k : b), low);
        dragH.current = null;
        el.classList.remove('dragging');
        el.style.height = `${hs[i]}px`;
        if (SNAPS[i] !== 'full') scroller.scrollTop = 0;
        setSnap(SNAPS[i]);
      }
      st = null;
    };
    // 電腦用滑鼠滾輪：往下滾展開，在最上面往上滾收起來
    let lock = 0;
    const wheel = (e: WheelEvent) => {
      const { canSnap: on, snap: now, low } = live.current;
      if (!on || Math.abs(e.deltaY) < 4 || e.timeStamp < lock) return;
      const cur = SNAPS.indexOf(now);
      if (e.deltaY > 0 && now !== 'full') {
        e.preventDefault();
        setSnap(SNAPS[cur + 1]);
      } else if (e.deltaY < 0 && SNAPS.indexOf(now) > low && scroller.scrollTop <= 0) {
        e.preventDefault();
        setSnap(SNAPS[cur - 1]);
      } else return;
      lock = e.timeStamp + 450;
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  const vx = target.cx - target.w / 2;
  const vy = target.cy - H / target.sc / 2;
  const scr = (x: number, y: number) => [(x - vx) * target.sc, (y - vy) * target.sc] as const;

  // 照片：先用挑過的精選照片（維基共享資源），沒有的才用日文維基百科條目的代表圖
  const photosOn = useStore((s) => s.settings.photos);
  const titles = useMemo(() => {
    const t: string[] = [];
    const need = (key: string, wiki: string) => !curated(key).length && t.push(wiki);
    REGIONS.forEach((r) => need(`r_${r.id}`, r.wiki));
    region?.cities.forEach((c) => need(`c_${c.id}`, c.wiki));
    city?.spots.forEach((sp) => need(`s_${sp.id}`, sp.wiki ?? sp.ja));
    return t;
  }, [region, city]);
  const photos = useWikiPhotos(titles);
  // 維基共享資源的優質照片（用英文名稱找）
  const cItems = useMemo(() => {
    const kw = SEARCH as Record<string, string>;
    const out: [string, CommonsQuery][] = [];
    const add = (key: string, extra?: Omit<CommonsQuery, 'q'>) => !curated(key).length && kw[key] && out.push([key, { q: kw[key], ...extra }]);
    REGIONS.forEach((r) => add(`r_${r.id}`));
    region?.cities.forEach((c) => add(`c_${c.id}`, { lat: c.lat, lng: c.lng, km: 3 }));
    city?.spots.forEach((sp) =>
      add(`s_${sp.id}`, { lat: sp.lat, lng: sp.lng, km: sp.cat === '自然' ? 2 : sp.cat === '美食' || sp.cat === '購物' ? 0.3 : 0.6 }),
    );
    return out;
  }, [region, city]);
  const commons = useCommonsPhotos(cItems);
  const pk = (key: string, wiki: string, w: 500 | 960 = 500): Photo | null => {
    if (!photosOn) return null;
    const c = commons[key]?.[0];
    return curated(key, w)[0] ?? (c ? (w === 960 ? bigger(c) : c) : null) ?? photos[wiki] ?? null;
  };
  const credits = (items: [string, string][]) => {
    const ps = items.map(([k, wiki]) => pk(k, wiki)).filter((p): p is Photo => !!p);
    const by = [...new Set(ps.filter((p) => p.credit).map((p) => p.credit))];
    const wiki = ps.some((p) => !p.credit);
    return [by.length ? `照片（維基共享資源）：${by.join('、')}。` : '', wiki ? '部分照片：日文維基百科各條目。' : ''].join('');
  };

  const open = (patch: Level) => {
    setLv(patch);
    setSnap('half');
    setAllShared(false);
    setCatPick(null);
    document.querySelector('.ex-scroll')?.scrollTo({ top: 0 });
  };
  const back = () => open(city ? { region: lv.region } : {});

  // 地圖上的點和標籤
  const dots: { x: number; y: number; size: number; cls: string }[] = [];
  const labels: {
    x: number;
    y: number;
    ax: number;
    ay: number;
    dx: number;
    dy: number;
    name: string;
    icon: ExRegion['icon'];
    tint: string;
    photo?: string;
    tag?: string;
    aria: string;
    on: () => void;
  }[] = [];
  if (level === 'japan') {
    for (const r of REGIONS) {
      const [x, y] = scr(r.at[0], r.at[1]);
      dots.push({ x, y, size: 7, cls: 'r' });
      const tag = r.tags[month];
      labels.push({
        x,
        y,
        ax: x,
        ay: y,
        dx: r.off[0],
        dy: r.off[1],
        name: r.name,
        icon: r.icon,
        tint: r.tint,
        photo: pk(`r_${r.id}`, r.wiki)?.src,
        tag,
        aria: r.name + (tag ? `，${month} 月：${tag}` : ''),
        on: () => open({ region: r.id }),
      });
    }
  } else if (level === 'region' && region) {
    for (const c of region.cities) {
      const [x, y] = scr(...mapXY(c.lng, c.lat));
      dots.push({ x, y, size: 11, cls: 'c' });
      // 下面的卡片已經有照片，地圖標籤只放圖示
      labels.push({
        x,
        y,
        ax: x,
        ay: y,
        dx: c.off[0],
        dy: c.off[1],
        name: c.name,
        icon: c.icon,
        tint: c.tint,
        aria: `看${c.name}`,
        on: () => open({ region: region.id, city: c.id }),
      });
    }
  } else if (city) {
    const [x, y] = scr(...mapXY(city.lng, city.lat));
    dots.push({ x, y, size: 16, cls: 'me' });
  }
  // 日本全圖的標籤跟著地圖大小縮放（預設位置是照 0.72 倍的地圖排的）
  // 地方的城市標籤：矮螢幕（iPhone SE）、地圖區比較擠時縮小一點
  const k =
    level === 'japan' ? Math.max(0.8, Math.min(1.15, target.sc / 0.72)) : level === 'region' && H - mapH - sat < 360 ? 0.86 : 1;
  const ratio = level === 'japan' ? target.sc / 0.72 : 1;
  // 擺標籤：先試預設的位置，碰到別的標籤、城市點、標題或畫面邊緣就換位置
  const fixed: Box[] = [
    ...(avoid ??
      (level === 'japan'
        ? [[14, sat + 20, 76, sat + 214] as Box]
        : [[10, sat + 10, 66, sat + 66] as Box, ...(level === 'region' && region ? [[W - 100, sat + 8, W - 8, sat + 150] as Box] : [])])),
    ...dots.map((d): Box => [d.x - d.size / 2 - 2, d.y - d.size / 2 - 2, d.x + d.size / 2 + 2, d.y + d.size / 2 + 2]),
  ];
  // 跟已經擺好的東西重疊多少面積（標籤之間至少留 4px）
  const overlap = (b: Box, placed: Box[]) =>
    placed.reduce(
      (t, o) => t + Math.max(0, Math.min(b[2] + 4, o[2]) - Math.max(b[0] - 4, o[0])) * Math.max(0, Math.min(b[3] + 2, o[3]) - Math.max(b[1] - 2, o[1])),
      0,
    );
  const candidates = labels.map((l) => {
    const half = ((52 + l.name.length * 16 + (l.tag ? 14 + l.tag.length * 12 : 0)) / 2) * k;
    const hh = 20 * k;
    const side = half + 10;
    const tries: [number, number][] = [
      [l.dx * ratio, l.dy * ratio],
      [0, -30],
      [0, 30],
      [side, 0],
      [-side, 0],
      [side * 0.7, -28],
      [-side * 0.7, -28],
      [side * 0.7, 28],
      [-side * 0.7, 28],
      [0, -62],
      [0, 62],
      [side * 1.2, -50],
      [-side * 1.2, -50],
    ];
    return tries.map(([dx, dy]): Box => {
      const x = Math.max(half + 6, Math.min(W - half - 6, l.ax + dx));
      const y = Math.max(sat + hh + 6, Math.min(H - mapH - hh - 4, l.ay + dy));
      return [x - half, y - hh, x + half, y + hh];
    });
  });
  // 依序擺：先試預設位置，碰到東西就換下一個；都會重疊就挑重疊最少的
  const placeAll = (order: number[]) => {
    const placed = [...fixed];
    const out: Box[] = [];
    let total = 0;
    for (const i of order) {
      const boxes = candidates[i];
      const best = boxes.find((b) => !overlap(b, placed)) ?? boxes.reduce((a, b) => (overlap(b, placed) < overlap(a, placed) ? b : a));
      total += overlap(best, placed);
      placed.push(best);
      out[i] = best;
    }
    return { out, total };
  };
  // 城市擠在一起時，換幾種擺放順序（原本的、由上到下、由下到上、反過來），挑重疊最少的
  const idx = labels.map((_, i) => i);
  const orders = [idx, [...idx].sort((a, b) => labels[a].ay - labels[b].ay), [...idx].sort((a, b) => labels[b].ay - labels[a].ay), [...idx].reverse()];
  let layout = placeAll(orders[0]);
  for (const o of orders.slice(1)) {
    if (!layout.total) break;
    const t = placeAll(o);
    if (t.total < layout.total) layout = t;
  }
  labels.forEach((l, i) => {
    const b = layout.out[i];
    l.x = (b[0] + b[2]) / 2;
    l.y = (b[1] + b[3]) / 2;
  });

  // 城市頁：自己收藏的、大家收藏的（內建精選已經有的不重複列）
  const isCurated = (p: { nameJa: string; nameZh: string; lat: number; lng: number }) =>
    !!city?.spots.some((sp) => isSamePlace({ nameJa: sp.ja, nameZh: sp.zh, lat: sp.lat, lng: sp.lng }, p));
  const myHere = useMemo(
    () =>
      city
        ? spots.filter((s) => (s.status === 'must' || s.status === 'maybe') && cityOf(s)?.city.id === city.id && !isCurated(s))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [city, spots],
  );
  const sharedHere = useMemo(
    () =>
      city
        ? shared.filter((p) => {
            const k = { nameJa: p.ja, nameZh: p.zh, lat: p.lat, lng: p.lng };
            return cityOf(p)?.city.id === city.id && !isCurated(k) && !spots.some((s) => isSamePlace(s, k));
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [city, shared, spots],
  );
  const sharedCats = [...new Set(sharedHere.map((p) => p.cat))];
  const sharedShown = allShared ? sharedHere.filter((p) => !catPick || p.cat === catPick) : sharedHere.slice(0, 4);

  /** 自己清單裡的景點 → 打開介紹 */
  const mineExtra = (s: Spot): Extra => {
    const w = cityOf(s);
    const pics = [s.photo, ...(s.gallery ?? [])].filter((p): p is Photo => !!p);
    const { id: _id, createdAt: _c, status: _st, ...base } = s;
    return { sp: spotToEx(s), city: w?.city ?? { name: s.city }, region: w?.region, pics, base };
  };
  /** 大家收藏的 → 打開介紹（收藏時連評價一起存） */
  const sharedExtra = (p: SharedPlace): Extra => {
    const w = cityOf(p);
    const cityName = w?.city.name ?? p.zh;
    const base = sharedToSpot(p, cityName);
    return { sp: { ...spotToEx({ ...base, id: p.ja, createdAt: 0, status: 'unsorted' }), id: `sh-${p.ja}` }, city: w?.city ?? { name: cityName }, region: w?.region, pics: p.photo ? [p.photo] : [], base };
  };
  const pickHit = (h: Hit) => {
    setSearching(false);
    if (h.type === 'region') return open({ region: h.region.id });
    if (h.type === 'city') return open({ region: h.region.id, city: h.city.id });
    if (h.type === 'curated') {
      open({ region: h.region.id, city: h.city.id });
      return setDetail(h.sp.id);
    }
    const ex = h.type === 'mine' ? mineExtra(h.spot) : sharedExtra(h.place);
    const w = cityOf(ex.sp);
    if (w) open({ region: w.region.id, city: w.city.id });
    setDetail(ex);
  };

  const must = spots.filter((s) => s.status === 'must').length;
  const heroH = H - mapH + 28;
  const heroW = Math.min(290, W * 0.74);

  const hero = city ? pk(`c_${city.id}`, city.wiki, 960) : null;
  const det = typeof detail === 'string' && city ? city.spots.find((s) => s.id === detail) : undefined;
  const extra = detail && typeof detail === 'object' ? detail : null;

  return (
    <div className="explore" ref={stage} data-level={level} data-snap={canSnap ? snap : undefined}>
      <div className="ex-sat" ref={satProbe} aria-hidden />
      <Doodles />
      <svg ref={svg} className="ex-map" aria-hidden width={W} height={H}>
        <defs>
          <path id="ex-coast" vectorEffect="non-scaling-stroke" d={COAST} />
        </defs>
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <use href="#ex-coast" stroke="#f3f6f1" strokeWidth="30" opacity=".45" />
          <use href="#ex-coast" stroke="#f5f7f2" strokeWidth="16" opacity=".7" />
          <use href="#ex-coast" stroke="#c8d7d3" strokeWidth="3.2" />
        </g>
        <g stroke="#fbf8f1" strokeWidth=".9" strokeLinejoin="round" strokeOpacity=".9">
          {Object.entries(MAP.regions).map(([k, d]) => (
            <path key={k} vectorEffect="non-scaling-stroke" fill={FILL[k]} d={d} className={k === lv.region ? 'on' : undefined} />
          ))}
        </g>
        <rect
          vectorEffect="non-scaling-stroke"
          x={MAP.okiBox[0]}
          y={MAP.okiBox[1]}
          width={MAP.okiBox[2]}
          height={MAP.okiBox[3]}
          rx="6"
          fill="none"
          stroke="#adc4c7"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
      </svg>
      <div className="ex-grain" aria-hidden />

      {!moving && level === 'japan' && (
        <div className="ex-fade" aria-hidden>
          {WAVES.map(([x, y], i) => {
            const [sx, sy] = scr(x, y);
            return sy < H - sheetH ? (
              <svg key={i} className="ex-doodle" style={{ left: sx, top: sy, width: 34, height: 10 }}>
                <use href="#dc-wave" />
              </svg>
            ) : null;
          })}
          {[
            {
              id: 'dc-fuji',
              x: FUJI[0],
              y: FUJI[1],
              w: 30,
              h: 20,
              center: true,
            },
            ...DECOR,
          ].map((d, i) => {
            const [sx, sy] = scr(d.x, d.y);
            const left = 'center' in d ? sx - 15 : sx;
            const top = 'center' in d ? sy - 24 : sy;
            return top > 0 && top < H - sheetH && left < W - 10 ? (
              <svg key={i} className="ex-doodle" style={{ left, top, width: d.w, height: d.h }}>
                <use href={`#${d.id}`} />
              </svg>
            ) : null;
          })}
        </div>
      )}

      {dots.map((d, i) => (
        <i key={i} className={`ex-dot ${d.cls}`} style={{ left: d.x, top: d.y, width: d.size, height: d.size }} aria-hidden />
      ))}
      {!moving &&
        labels.map((l) => (
          <button
            key={l.name}
            className="ex-label ex-fade"
            style={{
              left: l.x,
              top: l.y,
              scale: k === 1 ? undefined : String(k),
            }}
            aria-label={l.aria}
            onClick={l.on}
          >
            <span
              className="ex-ph"
              style={{
                backgroundColor: l.tint,
                boxShadow: `0 0 0 2px ${l.tint}`,
                backgroundImage: l.photo ? `url("${l.photo}")` : undefined,
              }}
            >
              {!l.photo && <ExIcon name={l.icon} size={15} width={1.6} />}
            </span>
            {l.name}
            {l.tag && (
              <span className="ex-tag">
                <i />
                {l.tag}
              </span>
            )}
          </button>
        ))}

      {level === 'japan' && (
        <div className="ex-title ex-fade">
          <h1>探索日本</h1>
          <span>EXPLORE JAPAN</span>
        </div>
      )}
      {level !== 'japan' && (
        <button className="ex-back" aria-label="回上一層" onClick={back}>
          <ChevronLeft aria-hidden />
        </button>
      )}
      <button className={`ex-find${level === 'japan' ? ' wide' : ''}`} aria-label="搜尋城市或景點" onClick={() => setSearching(true)}>
        <Search aria-hidden />
        {level === 'japan' && <span>搜尋</span>}
      </button>
      {level === 'region' && region && (
        <div className="ex-place ex-fade" key={region.id}>
          <h1>{region.name}</h1>
          <span>{region.kana}</span>
        </div>
      )}
      {level === 'city' && city && (
        <>
          {hero && (
            <div
              key={city.id}
              className="ex-hero ex-ph ex-fade"
              aria-hidden
              style={{
                width: heroW,
                height: heroH,
                backgroundImage: `url("${hero.src}")`,
                backgroundPosition: hero.pos ?? city.pos,
              }}
            />
          )}
          <div className="ex-city-title ex-fade" key={`t-${city.id}`}>
            {/* 「富良野・美瑛」這種兩個地名的，分成兩行直排 */}
            <h1 style={{ fontSize: titleSize(city.name) }}>
              {city.name.split('・').map((x, i) => (
                <span key={x}>
                  {i > 0 && <br />}
                  {x}
                </span>
              ))}
            </h1>
            <span>{city.kana}</span>
          </div>
        </>
      )}

      {canSnap && (
        <div className="ex-mini" aria-hidden>
          {(city ?? region)?.name}
        </div>
      )}
      <section
        ref={sheet}
        className="ex-sheet"
        style={{ height: sheetH }}
        aria-label={level === 'japan' ? '選擇地方' : (city ?? region)?.name}
      >
        <svg className="ex-wave-top" viewBox="0 0 390 22" preserveAspectRatio="none" aria-hidden>
          <path d="M0 22V12C40 2 80 2 120 10s80 10 125 2 95-12 145 0V22z" />
        </svg>
        {canSnap && (
          <button
            className="ex-grip"
            aria-label={snap === 'full' ? '收起清單，看地圖' : '展開清單'}
            aria-expanded={snap === 'full'}
            onClick={() => setSnap(snap === 'full' ? 'half' : 'full')}
          >
            <i />
          </button>
        )}
        <div className="ex-scroll">
          {level === 'japan' && (
            <div className="ex-stack">
              <div className="ex-head">
                <h2>幾月出發？</h2>
                <span>地圖上會標出當月的季節亮點</span>
              </div>
              <div className="ex-months" role="radiogroup" aria-label="出發月份">
                {Array.from({ length: 12 }, (_, i) => (
                  <button key={i} role="radio" aria-checked={i + 1 === month} aria-label={`${i + 1} 月`} onClick={() => setMonth(i + 1)}>
                    {i + 1}
                  </button>
                ))}
              </div>
              <Credit text={`地圖輪廓：地球地圖日本（國土地理院）。${credits(REGIONS.map((r) => [`r_${r.id}`, r.wiki]))}`} />
            </div>
          )}

          {level === 'region' && region && (
            <div className="ex-stack ex-fade" key={region.id}>
              <p className="ex-text">{region.desc}</p>
              <div className="ex-facts">
                <div>
                  建議玩 <b>{region.days}</b>
                </div>
                <div>
                  機場 <b>{region.airport}</b>
                </div>
              </div>
              {region.cities.length > 0 ? (
                <div className="ex-cities">
                  {region.cities.map((c, i) => {
                    const ph = pk(`c_${c.id}`, c.wiki);
                    return (
                      <button key={c.id} onClick={() => open({ region: region.id, city: c.id })} aria-label={`看${c.name}`}>
                        <span
                          className="ex-ph"
                          style={{
                            borderRadius: BLOB[i % BLOB.length],
                            boxShadow: `0 0 0 4px ${c.tint}`,
                            backgroundImage: ph ? `url("${ph.src}")` : undefined,
                            backgroundPosition: ph?.pos,
                          }}
                        >
                          {!ph && <ExIcon name={c.icon} size={28} width={1.5} />}
                        </span>
                        <b>{c.name}</b>
                        <small>{c.days}</small>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="ex-soon">
                  <p>
                    {region.name}
                    的城市和景點還在整理中，很快就會加上。想先去的話，可以貼遊記文章，讓 AI 幫你整理景點。
                  </p>
                  <button onClick={() => go('collect')}>
                    用文章加景點
                    <ArrowRight aria-hidden />
                  </button>
                </div>
              )}
              {region.cities.length > 0 && <Credit text={credits(region.cities.map((c) => [`c_${c.id}`, c.wiki]))} />}
            </div>
          )}

          {level === 'city' && city && region && (
            <div className="ex-stack ex-fade" key={city.id}>
              <div className="ex-cityhead">
                <p className="ex-text">{city.short}</p>
                <span className="ex-pill">
                  建議 <b>{city.days}</b>
                </span>
              </div>
              <div>
                <h3 className="ex-sub">什麼時候去</h3>
                <div
                  className="ex-season"
                  aria-label={`推薦月份：${city.season
                    .map((v, i) => (v === 2 ? `${i + 1} 月` : ''))
                    .filter(Boolean)
                    .join('、')}`}
                >
                  {city.season.map((v, i) => (
                    <div key={i} className={i + 1 === month ? 'now' : undefined} aria-hidden>
                      <i className={`v${v}`} />
                      {i + 1}
                    </div>
                  ))}
                </div>
                <p className="ex-note">{city.seasonNote}</p>
              </div>
              <h3 className="ex-sub">
                有名的景點<span>點愛心加入必去</span>
              </h3>
              <ul className="ex-spots">
                {city.spots.map((sp, i) => {
                  const mine = findMine(spots, sp);
                  const on = mine?.status === 'must' || mine?.status === 'maybe';
                  const ph = pk(`s_${sp.id}`, sp.wiki ?? sp.ja);
                  return (
                    <li key={sp.id}>
                      <button className="ex-spot" onClick={() => setDetail(sp.id)}>
                        <span
                          className="ex-ph"
                          style={{
                            borderRadius: BLOB[(i + 2) % BLOB.length],
                            backgroundImage: ph ? `url("${ph.src}")` : undefined,
                          }}
                        >
                          {!ph && <ExIcon name={sp.icon} size={26} width={1.5} />}
                          <em>{String(i + 1).padStart(2, '0')}</em>
                        </span>
                        <span className="ex-spot-text">
                          <b>{sp.zh}</b>
                          <small>{sp.line}</small>
                          <span className="ex-meta">
                            {sp.cat} · 約 {sp.stay >= 60 ? `${Math.round(sp.stay / 6) / 10} 小時` : `${sp.stay} 分鐘`}
                            {mine && mine.status !== 'unsorted' && (
                              <span className={`ex-status s-${mine.status}`}>
                                {mine.status === 'must' ? '必去' : mine.status === 'maybe' ? '可去' : '不去'}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                      <button
                        className={`ex-heart${on ? ' on' : ''}${mine?.status === 'maybe' ? ' maybe' : ''}`}
                        aria-pressed={on}
                        aria-label={on ? `從清單拿掉 ${sp.zh}` : `${sp.zh} 加入必去`}
                        onClick={() => setExplore(sp, city, region, on ? null : 'must', pk(`s_${sp.id}`, sp.wiki ?? sp.ja, 960))}
                      >
                        <Heart aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {myHere.length > 0 && (
                <div>
                  <h3 className="ex-sub">
                    你收藏的<span>從文章、搜尋加的</span>
                  </h3>
                  <div className="ex-mine">
                    {myHere.map((s) => (
                      <button key={s.id} className={`s-${s.status}`} onClick={() => setDetail(mineExtra(s))}>
                        <Heart aria-hidden />
                        {s.nameZh}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {sharedHere.length > 0 && (
                <div>
                  <h3 className="ex-sub">
                    大家也去<span>一起用這個 App 的人收藏的</span>
                  </h3>
                  {allShared && sharedCats.length > 1 && (
                    <div className="ex-cats" role="radiogroup" aria-label="類型">
                      {[null, ...sharedCats].map((c) => (
                        <button key={c ?? 'all'} role="radio" aria-checked={catPick === c} onClick={() => setCatPick(c)}>
                          {c ?? '全部'}
                        </button>
                      ))}
                    </div>
                  )}
                  <ul className="ex-others">
                    {sharedShown.map((p) => (
                      <li key={p.ja}>
                        <button className="ex-other" onClick={() => setDetail(sharedExtra(p))}>
                          <b>{p.zh}</b>
                          <small>
                            {p.cat}・{p.count} 人收藏
                          </small>
                        </button>
                        <button
                          className="ex-heart"
                          aria-label={`${p.zh} 加入必去`}
                          onClick={() => {
                            const ex = sharedExtra(p);
                            setExplore(ex.sp, ex.city, ex.region, 'must', p.photo, ex.base);
                          }}
                        >
                          <Heart aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {!allShared && sharedHere.length > 4 && (
                    <button className="ex-more" onClick={() => setAllShared(true)}>
                      看全部 {sharedHere.length} 個
                    </button>
                  )}
                </div>
              )}
              <p className="ex-credit">門票、時間是大約的參考，出發前請看官方最新公告。</p>
              <Credit text={credits([[`c_${city.id}`, city.wiki], ...city.spots.map((sp): [string, string] => [`s_${sp.id}`, sp.wiki ?? sp.ja])])} />
            </div>
          )}
        </div>
        {level !== 'japan' && must > 0 && (
          <div className="ex-cta">
            <button onClick={() => (useStore.getState().trip.setup ? goPlan() : openTrip('setup'))}>
              必去 {must} 個景點・排行程
              <ArrowRight aria-hidden />
            </button>
          </div>
        )}
      </section>

      {det && city && region && (
        <SpotSheet
          sp={det}
          city={city}
          region={region}
          pics={
            !photosOn
              ? []
              : curated(`s_${det.id}`).length
                ? curated(`s_${det.id}`)
                : commons[`s_${det.id}`]?.length
                  ? commons[`s_${det.id}`]!.map(bigger)
                  : photos[det.wiki ?? det.ja]
                    ? [photos[det.wiki ?? det.ja]!]
                    : []
          }
          onClose={() => setDetail(null)}
        />
      )}
      {extra && (
        <SpotSheet
          key={extra.sp.id}
          sp={extra.sp}
          city={extra.city}
          region={extra.region}
          pics={photosOn ? extra.pics : []}
          base={extra.base}
          onClose={() => setDetail(null)}
        />
      )}
      {searching && <ExploreSearch onPick={pickHit} onClose={() => setSearching(false)} />}
    </div>
  );
}

/** 照片、地圖來源：收起來，點開才看作者和授權 */
function Credit({ text }: { text: string }) {
  if (!text) return null;
  return (
    <details className="ex-credit">
      <summary>照片與地圖來源</summary>
      {text}
    </details>
  );
}

/** 維基共享資源的檔名（不同尺寸的縮圖算同一張） */
const fileOf = (p: Photo) =>
  decodeURIComponent(p.page.slice(p.page.lastIndexOf('/') + 1))
    .replace(/^File:/, '')
    .replace(/ /g, '_');

/** 景點介紹：照片、介紹、看點、資訊、小撇步，和加入必去／可去 */
function SpotSheet({
  sp,
  city,
  region,
  pics,
  base: given,
  onClose,
}: {
  sp: ExSpot;
  city: Pick<ExCity, 'name'>;
  region?: ExRegion;
  pics: Photo[];
  base?: Base;
  onClose: () => void;
}) {
  const photo = pics[0] ?? null;
  const spots = useStore((s) => s.spots);
  const photosOn = useStore((s) => s.settings.photos);
  const mine = findMine(spots, sp);
  const [gallery, setGallery] = useState<Photo[] | undefined>(mine?.gallery);
  const base = useMemo(
    () => ({
      ...(given ?? toSpot(sp, city, photo)),
      id: `ex-${sp.id}`,
      createdAt: 0,
      status: 'unsorted' as Status,
    }),
    [sp, city, photo, given],
  );
  useEffect(() => {
    if (gallery?.length || !photosOn) return;
    let alive = true;
    findGallery(base)
      .then((g) => alive && setGallery(g))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, photosOn]);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [onClose]);

  const s: Spot = {
    ...base,
    // 精選照片在前，再接附近拍的照片（同一張不重複）
    gallery: [...pics, ...(gallery ?? []).filter((g) => !pics.some((p) => fileOf(p) === fileOf(g)))].slice(0, 12),
  };
  const pick = (st: Status | null) => {
    setExplore(sp, city, region, st, photo, given);
    // 已經抓到的照片一起存起來，清單上不用再找一次
    const id = findMine(useStore.getState().spots, sp)?.id;
    if (id && s.gallery?.length && !findMine(useStore.getState().spots, sp)?.gallery?.length) useStore.getState().updateSpot(id, { gallery: s.gallery });
  };
  const cur = mine?.status;
  const opts: [Status, string][] = [
    ['must', '必去'],
    ['maybe', '可去'],
    ['skip', '不去'],
  ];
  return createPortal(
    <div className="ex-detail-wrap" onClick={onClose}>
      <div className="ex-detail" role="dialog" aria-modal="true" aria-label={sp.zh} onClick={(e) => e.stopPropagation()}>
        <button ref={close} className="ex-close" aria-label="關閉" onClick={onClose}>
          <X aria-hidden />
        </button>
        <div className="ex-detail-body">
          <Gallery s={s} className="ex-gallery" />
          <header className="ex-dhead">
            <span className="ex-cat">
              <ExIcon name={sp.icon} size={14} />
              {city.name}・{sp.cat}
            </span>
            <h2>{sp.zh}</h2>
            <p lang="ja">{sp.ja}</p>
          </header>
          <p className="ex-text">{sp.summary}</p>
          <Highlights s={s} />
          <Facts s={s} />
          {sp.hours && <p className="ex-note">開放時間：{sp.hours}</p>}
          <Tips s={s} />
          <MapActions s={s} />
          <p className="ex-credit">門票、時間是大約的參考，出發前請看官方最新公告。</p>
        </div>
        <div className="ex-pick" role="group" aria-label="加到哪裡">
          {opts.map(([st, label]) => (
            <button key={st} className={`p-${st}`} aria-pressed={cur === st} onClick={() => pick(cur === st ? null : st)}>
              {st !== 'skip' && <Heart aria-hidden />}
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
