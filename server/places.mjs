// 大家收藏的地點：每個人把自己標成必去、可去的地點送上來，合併後給「探索」的「大家也去」用。
//
// - 只存地點本身（名稱、座標、類型、AI 寫的介紹），不存文章原句、旅行日期、筆記
// - 每次上傳都整份換掉這個人的清單（拿掉的地點就不見了，不留紀錄）
// - 至少 MIN_SHARE 個不同的人收藏才會出現（人少的時候，看到「1 人收藏」就猜得到是誰）
// - 資料在 DATA_DIR/places.json，key 是名字的雜湊，檔案裡不直接寫名字
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CATEGORIES = ['景點', '寺社', '自然', '購物', '美食', '咖啡甜點', '體驗', '夜景', '其他'];
const MAX_PLACES = 400;

export function createPlaces(dataDir, minShare = 2) {
  const FILE = join(dataDir, 'places.json');
  /** { [名字雜湊]: { at, places: Place[] } } */
  let byUser = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  let cache = null;

  const keyOf = (name) => createHash('sha256').update('trip-places:' + name).digest('hex').slice(0, 24);

  function save() {
    const tmp = FILE + '.tmp';
    writeFileSync(tmp, JSON.stringify(byUser), { mode: 0o600 });
    renameSync(tmp, FILE);
    cache = null;
  }

  /** 整份換掉這個人的清單；回傳實際收下幾個 */
  function put(name, list) {
    if (!Array.isArray(list)) throw new Error('格式不對');
    const places = [];
    for (const raw of list.slice(0, MAX_PLACES)) {
      const p = clean(raw);
      if (p && !places.some((q) => samePlace(p, q))) places.push(p);
    }
    if (places.length) byUser[keyOf(name)] = { at: Date.now(), places };
    else delete byUser[keyOf(name)];
    save();
    return places.length;
  }

  /** 合併所有人的清單：同一個地方算一個，count = 幾個不同的人收藏 */
  function shared() {
    if (cache) return cache;
    const groups = [];
    for (const { places } of Object.values(byUser)) {
      const seen = new Set();
      for (const p of places) {
        const g = groups.find((x) => samePlace(x.best, p));
        if (!g) {
          const ng = { best: p, list: [p], count: 1 };
          groups.push(ng);
          seen.add(ng);
        } else if (!seen.has(g)) {
          seen.add(g);
          g.count++;
          g.list.push(p);
          // 介紹寫得最完整的那份當代表
          if ((p.summary?.length ?? 0) > (g.best.summary?.length ?? 0)) g.best = p;
        }
      }
    }
    cache = groups
      .filter((g) => g.count >= minShare)
      .map((g) => ({
        ...g.best,
        takes: [...new Set(g.list.flatMap((p) => p.takes))].slice(0, 3),
        photo: g.best.photo ?? g.list.find((p) => p.photo)?.photo ?? null,
        count: g.count,
      }))
      .sort((a, b) => b.count - a.count);
    return cache;
  }

  return { put, shared };
}

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const strs = (v, n, max) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** 只留下該有的欄位，長度、範圍不對的丟掉 */
function clean(r) {
  if (!r || typeof r !== 'object') return null;
  const zh = str(r.zh, 60);
  const ja = str(r.ja, 80);
  const lat = num(r.lat, 20, 46.5);
  const lng = num(r.lng, 122, 154);
  if (!zh || !ja || lat == null || lng == null) return null;
  const ph = r.photo && typeof r.photo === 'object' ? r.photo : null;
  const photo =
    ph && /^https:\/\/upload\.wikimedia\.org\//.test(ph.src ?? '') && /^https:\/\/[a-z.]*wiki[mp]edia\.org\//.test(ph.page ?? '')
      ? { src: str(ph.src, 500), page: str(ph.page, 500), ...(str(ph.credit, 120) ? { credit: str(ph.credit, 120) } : {}) }
      : null;
  return {
    zh,
    ja,
    lat: Math.round(lat * 1e5) / 1e5,
    lng: Math.round(lng * 1e5) / 1e5,
    cat: CATEGORIES.includes(r.cat) ? r.cat : '其他',
    summary: str(r.summary, 300) ?? '',
    hl: strs(r.hl, 5, 40),
    tips: strs(r.tips, 6, 60),
    takes: strs(r.takes, 3, 60),
    stay: num(r.stay, 5, 600) ?? 60,
    ticket: str(r.ticket, 60),
    hours: str(r.hours, 40),
    closed: str(r.closed, 60),
    best: str(r.best, 60),
    reserve: str(r.reserve, 80),
    photo,
  };
}

// ── 同一個地方（跟 App 的 isSamePlace 一樣）──────────
const norm = (s) => s.replace(/[\s「」『』（）()・･\-ー〜~　]/g, '').toLowerCase();
function km(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function samePlace(a, b) {
  const na = norm(a.ja);
  const nb = norm(b.ja);
  if (na && na === nb) return true;
  if (norm(a.zh) === norm(b.zh)) return true;
  return km(a, b) < 0.25 && (na.includes(nb) || nb.includes(na));
}
