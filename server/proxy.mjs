#!/usr/bin/env node
// 旅行規劃 App 的 Claude 轉送程式：金鑰只放在伺服器，朋友用各自的密碼使用。
//
// - 只轉送 App 自己會用到的請求（Messages API、允許的模型、網頁讀取工具），不能拿來做別的事
// - 每個人每月有花費上限，用量記在 DATA_DIR/usage.json
// - 同一個 IP 密碼錯太多次會暫時擋掉；每個人每分鐘最多 N 次請求
//
// 不需要安裝任何套件（Node 20 以上）。設定用環境變數：
//   ANTHROPIC_API_KEY  必填
//   PORT               預設 8787
//   HOST               預設 127.0.0.1（只讓本機的 Nginx 連進來）
//   DATA_DIR           預設 ./data（users.json、usage.json）
//   ALLOWED_MODELS     預設 claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5
//   RATE_PER_MIN       每人每分鐘最多幾次，預設 12
//   UPSTREAM           預設 https://api.anthropic.com（測試用）
//   WEB_DIR            有設的話順便提供網頁檔案（用 Cloudflare Tunnel、沒有 Nginx 時）
//   IP_HEADER          從哪個 header 拿朋友的真實 IP：Cloudflare Tunnel 用 cf-connecting-ip，
//                      Nginx 用 x-real-ip（預設）。用來擋一直猜密碼的人。
//   MIN_SHARE          「大家也去」至少幾個人收藏才顯示，預設 2
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { createPlaces } from './places.mjs';

const KEY = process.env.ANTHROPIC_API_KEY;
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || new URL('./data', import.meta.url).pathname;
const UPSTREAM = (process.env.UPSTREAM || 'https://api.anthropic.com').replace(/\/$/, '');
const ALLOWED_MODELS = new Set((process.env.ALLOWED_MODELS || 'claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5').split(',').map((s) => s.trim()));
const RATE_PER_MIN = Number(process.env.RATE_PER_MIN || 12);
const WEB_DIR = process.env.WEB_DIR ? resolve(process.env.WEB_DIR) : null;
const IP_HEADER = (process.env.IP_HEADER || 'x-real-ip').toLowerCase();
/** 一次請求最大多少（截圖轉成 base64 會變大） */
const MAX_BODY = 30 * 1024 * 1024;
const MAX_TOKENS = 16000;
const KEEPALIVE_MS = Number(process.env.KEEPALIVE_MS || 15_000);
/** App 會用到的 beta 功能 */
const ALLOWED_BETAS = new Set(['server-side-fallback-2026-07-01']);

/** Claude API 價格（美元 / 每百萬 tokens），跟 src/cost.ts 一致 */
const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-opus-5': { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5': { in: 2, out: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};

if (!KEY) {
  console.error('缺少 ANTHROPIC_API_KEY');
  process.exit(1);
}
mkdirSync(DATA_DIR, { recursive: true });
const USERS_FILE = join(DATA_DIR, 'users.json');
const USAGE_FILE = join(DATA_DIR, 'usage.json');
const places = createPlaces(DATA_DIR, Math.max(1, Number(process.env.MIN_SHARE || 2)));

const hashPassword = (pw) => createHash('sha256').update(pw.trim()).digest('hex');

// 使用者清單：檔案改了（用 users.mjs 新增、刪除）就自動重新讀，不用重開
let users = { byHash: new Map(), mtime: 0 };
function loadUsers() {
  if (!existsSync(USERS_FILE)) return users;
  const mtime = statSync(USERS_FILE).mtimeMs;
  if (mtime === users.mtime) return users;
  const data = JSON.parse(readFileSync(USERS_FILE, 'utf8'));
  users = { byHash: new Map(data.users.map((u) => [u.hash, u])), mtime };
  return users;
}

const month = () => new Date().toISOString().slice(0, 7);
let usage = existsSync(USAGE_FILE) ? JSON.parse(readFileSync(USAGE_FILE, 'utf8')) : {};
function addUsage(name, usd, entry) {
  const m = month();
  usage[m] ??= {};
  usage[m][name] ??= { usd: 0, requests: 0 };
  usage[m][name].usd += usd;
  usage[m][name].requests += 1;
  usage[m][name].last = entry;
  const tmp = USAGE_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(usage, null, 1));
  renameSync(tmp, USAGE_FILE);
}
const usedThisMonth = (name) => usage[month()]?.[name]?.usd ?? 0;

function costOf(u, model) {
  const p = PRICES[model] ?? PRICES['claude-opus-5-5'];
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  let { in: pin, out: pout } = p;
  if (model === 'claude-haiku-5-5' && u.input_tokens + cacheRead + cacheWrite > 100_000) [pin, pout] = [0.5, 2.5];
  // 網頁讀取工具：讀進來的內容已經算在 input tokens 裡
  return (u.input_tokens * pin + u.output_tokens * pout + cacheRead * p.cacheRead + cacheWrite * p.cacheWrite) / 1_000_000;
}

// 密碼錯太多次：同一個 IP 15 分鐘內錯 10 次就擋 15 分鐘
const fails = new Map();
const blocked = (ip) => {
  const f = fails.get(ip);
  return !!f && f.count >= 10 && Date.now() - f.since < 15 * 60_000;
};
function failed(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() - f.since > 15 * 60_000) fails.set(ip, { count: 1, since: Date.now() });
  else f.count++;
}
const recent = new Map();
function rateOk(name) {
  const now = Date.now();
  const list = (recent.get(name) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= RATE_PER_MIN) return false;
  list.push(now);
  recent.set(name, list);
  return true;
}

/** 回傳跟 Claude API 一樣格式的錯誤，App 會直接顯示 message */
function fail(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ type: 'error', error: { type: 'trip_proxy', message } }));
}

function auth(req, res) {
  const ip = req.headers[IP_HEADER] || req.socket.remoteAddress;
  if (blocked(ip)) return fail(res, 429, '密碼錯太多次，15 分鐘後再試'), null;
  const pw = String(req.headers['x-trip-password'] || '');
  const user = pw && loadUsers().byHash.get(hashPassword(pw));
  if (!user) {
    failed(ip);
    return fail(res, 401, '密碼不對，請跟架設的人確認'), null;
  }
  return user;
}

const status = (user) => ({ name: user.name, usedUsd: Math.round(usedThisMonth(user.name) * 100) / 100, limitUsd: user.limitUsd, month: month() });

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new Error('too_large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** 只允許 App 自己會送的請求 */
function checkBody(b) {
  if (!b || typeof b !== 'object') return '格式不對';
  if (!ALLOWED_MODELS.has(b.model)) return `不能使用這個模型：${b.model}`;
  if (b.stream) return '不支援串流';
  if (typeof b.max_tokens !== 'number' || b.max_tokens > MAX_TOKENS) return 'max_tokens 太大';
  for (const t of b.tools ?? []) {
    if (!/^web_fetch_/.test(t.type) || (t.max_uses ?? 99) > 3) return '不允許的工具';
  }
  return null;
}

// ── 網頁檔案（WEB_DIR）────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};
function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return fail(res, 400, '網址不對');
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = resolve(WEB_DIR, '.' + rel);
  if (!file.startsWith(WEB_DIR + sep)) return fail(res, 404, '找不到');
  let st;
  try {
    st = statSync(file);
  } catch {
    st = null;
  }
  if (!st?.isFile()) return fail(res, 404, '找不到');
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const headers = {
    'content-type': MIME[extname(file)] || 'application/octet-stream',
    // 檔名有雜湊值的放心快取；其他每次確認（沒變只回 304），更新後朋友才不會卡在舊版
    'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    etag,
    'x-content-type-options': 'nosniff',
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, { ...headers, 'content-length': st.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

/**
 * 轉送給 Claude。先回 200 並每 15 秒送一個空白：Cloudflare 100 秒沒收到回應就會斷線，
 * 而讀長文章常常超過 100 秒。真正的狀態碼放在 JSON 的 trip_status（App 會還原）。
 */
async function forward(res, url, headers, body) {
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' });
  res.on('error', () => {}); // 朋友中途關掉頁面
  const ping = () => !res.destroyed && res.write(' ');
  ping();
  const keep = setInterval(ping, KEEPALIVE_MS);
  let status = 502;
  let text;
  try {
    const up = await fetch(`${UPSTREAM}/v1/messages${url.search}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(280_000) });
    status = up.status;
    text = await up.text();
  } catch (e) {
    console.error(new Date().toISOString(), e);
    text = JSON.stringify({ type: 'error', error: { type: 'trip_proxy', message: e.name === 'TimeoutError' ? 'Claude 回應太久，請再試一次' : '轉送失敗，請稍後再試' } });
  } finally {
    clearInterval(keep);
  }
  let j = null;
  try {
    j = JSON.parse(text);
  } catch {
    j = { type: 'error', error: { type: 'api_error', message: `Claude 回應格式不對（${status}）` } };
    if (status === 200) status = 502;
  }
  if (status !== 200) j.trip_status = status;
  if (!res.destroyed) res.end(JSON.stringify(j));
  return j;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Nginx 會把 /api/ 轉過來，這裡兩種路徑都接受
  const path = url.pathname.replace(/^\/api/, '');
  try {
    if (WEB_DIR && !url.pathname.startsWith('/api/') && (req.method === 'GET' || req.method === 'HEAD')) return serveStatic(req, res, url.pathname);
    if (req.method === 'GET' && path === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, mode: 'proxy' }));
    }
    if (req.method === 'GET' && path === '/me') {
      const user = auth(req, res);
      if (!user) return;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(status(user)));
    }
    // 大家收藏的地點：PUT 整份換掉自己的清單，GET 拿合併後的（只有地點，沒有是誰收藏的）
    if (path === '/places' && (req.method === 'GET' || req.method === 'PUT')) {
      const user = auth(req, res);
      if (!user) return;
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ places: places.shared() }));
      }
      if (!rateOk(user.name)) return fail(res, 429, '太頻繁了，等一分鐘再試');
      let body;
      try {
        const text = await readBody(req);
        if (text.length > 2 * 1024 * 1024) throw new Error('too_large');
        body = JSON.parse(text);
      } catch (e) {
        return fail(res, e.message === 'too_large' ? 413 : 400, e.message === 'too_large' ? '內容太大' : '格式不對');
      }
      let saved;
      try {
        saved = places.put(user.name, body?.places);
      } catch {
        return fail(res, 400, '格式不對');
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ saved }));
    }
    if (req.method === 'POST' && path === '/v1/messages') {
      const user = auth(req, res);
      if (!user) return;
      if (user.limitUsd != null && usedThisMonth(user.name) >= user.limitUsd) return fail(res, 402, `這個月的額度（US$${user.limitUsd}）用完了，下個月會重新計算`);
      if (!rateOk(user.name)) return fail(res, 429, '太頻繁了，等一分鐘再試');
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (e) {
        return fail(res, e.message === 'too_large' ? 413 : 400, e.message === 'too_large' ? '內容太大（截圖太多或太長）' : '格式不對');
      }
      const bad = checkBody(body);
      if (bad) return fail(res, 400, bad);

      const betas = String(req.headers['anthropic-beta'] || '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => ALLOWED_BETAS.has(s));
      const headers = {
        'content-type': 'application/json',
        'x-api-key': KEY,
        'anthropic-version': String(req.headers['anthropic-version'] || '2023-06-01'),
        ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}),
      };
      const j = await forward(res, url, headers, body);
      if (j.usage) {
        const usd = costOf(j.usage, j.model ?? body.model);
        addUsage(user.name, usd, { at: new Date().toISOString(), model: j.model ?? body.model, usd: Math.round(usd * 10000) / 10000 });
      }
      return;
    }
    fail(res, 404, '找不到');
  } catch (e) {
    console.error(new Date().toISOString(), e);
    if (!res.headersSent) fail(res, 502, e.name === 'TimeoutError' ? 'Claude 回應太久，請再試一次' : '轉送失敗，請稍後再試');
  }
});

server.requestTimeout = 300_000;
server.listen(PORT, HOST, () => console.log(`trip-planner proxy on http://${HOST}:${PORT}，資料在 ${DATA_DIR}`));
