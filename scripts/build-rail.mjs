// 把「駅データ.jp」的車站、路線 CSV 轉成 App 用的精簡鐵路網 public/rail.json
//
// 用法：node scripts/build-rail.mjs [station.csv] [line.csv]
// 沒給檔案就從 GitHub 下載（piuccio/open-data-jp-railway-lines 裡的 2018 年版免費資料）。
//
// 資料只有車站座標和「車站在路線上的順序」，沒有相鄰車站表，所以：
// - 順序上突然跳很遠（支線接在主線後面）就切開，支線的第一站接回主線上最近的車站
// - 頭尾很近、站數夠多的路線（山手線、大阪環状線）接成環狀
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'https://raw.githubusercontent.com/piuccio/open-data-jp-railway-lines/master/input/';

async function text(path, name) {
  if (path) return readFileSync(path, 'utf8');
  const res = await fetch(SRC + name);
  if (!res.ok) throw new Error(`下載失敗：${name} ${res.status}`);
  return res.text();
}

function parseCsv(s) {
  const [head, ...rows] = s.trim().split(/\r?\n/);
  const keys = head.split(',');
  return rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [keys[i], v])));
}

const rad = (d) => (d * Math.PI) / 180;
function km(a, b) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

// 路線種類：0 新幹線、1 JR、2 私鐵、3 地下鐵、4 單軌・新交通、5 路面電車、6 纜車
function category(name, company) {
  if (/新幹線/.test(name)) return 0;
  if (/ケーブル|ロープウェ|鋼索/.test(name)) return 6;
  if (/都電|阪堺|広電|京福|市電|路面|世田谷線|富山地鉄富山|富山ライトレール|万葉線|とさでん|長崎電気軌道|熊本市|鹿児島市|函館市|札幌市電|岡山電気軌道|豊橋鉄道東田|福井鉄道|伊予鉄道(城北|城南|本町|大手町|花園)/.test(name)) return 5;
  if (/モノレール|ライナー|ゆりかもめ|ニュートラム|ポートタウン|シーサイドライン|ゆいレール|新交通|リゾートライン|山万|スカイレール/.test(name)) return 4;
  if (/地下鉄|メトロ|都営(浅草|三田|新宿|大江戸)|夢かもめ/.test(name)) return 3;
  if (company >= 1 && company <= 6) return 1;
  return 2;
}

// 顯示用的路線名：去掉「(東京～熱海)」這種區間，JR 的線補上「JR」
function lineLabel(name, company) {
  let n = name.replace(/[(（【].*?[)）】]/g, '').trim();
  if (company >= 1 && company <= 6 && !/^JR|新幹線/.test(n)) n = 'JR' + n;
  n = n.replace(/^京福電鉄嵐山本線$/, '嵐電嵐山本線').replace(/^京福電鉄北野線$/, '嵐電北野線');
  return n;
}

// 2018 年以後改名的車站（只改顯示名稱）
const RENAME = [
  [/^阪急/, '梅田', '大阪梅田'],
  [/^阪神/, '梅田', '大阪梅田'],
  [/^阪急/, '河原町', '京都河原町'],
  [/^阪急/, '三宮', '神戸三宮'],
];

const stations = parseCsv(await text(process.argv[2], 'station20180330free.csv')).filter((r) => r.e_status === '0');
const linesCsv = parseCsv(await text(process.argv[3], 'line20180424free.csv')).filter((r) => r.e_status === '0');

const byLine = new Map();
for (const r of stations) {
  if (!byLine.has(r.line_cd)) byLine.set(r.line_cd, []);
  byLine.get(r.line_cd).push(r);
}

const st = []; // [名稱, 緯度×1e5, 經度×1e5, 車站群組]
const groupIdx = new Map();
const lines = [];
const pts = []; // 計算用：每一站的座標

for (const l of linesCsv) {
  const rows = (byLine.get(l.line_cd) ?? []).sort((a, b) => Number(a.e_sort) - Number(b.e_sort));
  // 觀光小火車（嵯峨野トロッコ等）要預約、班次少，不當作交通工具
  if (rows.length < 2 || /観光/.test(l.line_name)) continue;
  const company = Number(l.company_cd);
  const label = lineLabel(l.line_name, company);
  const ids = rows.map((r) => {
    let name = r.station_name;
    for (const [re, from, to] of RENAME) if (re.test(l.line_name) && name === from) name = to;
    if (!groupIdx.has(r.station_g_cd)) groupIdx.set(r.station_g_cd, groupIdx.size);
    const p = { lat: Number(r.lat), lng: Number(r.lon) };
    pts.push(p);
    st.push([name, Math.round(p.lat * 1e5), Math.round(p.lng * 1e5), groupIdx.get(r.station_g_cd)]);
    return st.length - 1;
  });

  // 切出支線
  const gaps = ids.slice(1).map((id, i) => km(pts[ids[i]], pts[id]));
  const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  const limit = Math.max(4.5, median * 4);
  const seqs = [[ids[0]]];
  ids.slice(1).forEach((id, i) => {
    // 支線的第一站會「跳回」前面某一站附近；一般的長站距是一路往外走，不會比前一站更靠近更早的車站
    const before = ids.slice(0, i);
    const near = before.length ? before.reduce((x, y) => (km(pts[y], pts[id]) < km(pts[x], pts[id]) ? y : x)) : null;
    const jumpsBack = near !== null && km(pts[near], pts[id]) < gaps[i] / 2;
    if (gaps[i] > limit && jumpsBack) {
      seqs.push(km(pts[near], pts[id]) <= Math.max(3, median * 2.5) ? [near, id] : [id]);
    } else seqs[seqs.length - 1].push(id);
  });
  // 環狀線
  const main = seqs[0];
  if (main.length >= 10 && km(pts[main[0]], pts[main[main.length - 1]]) <= median * 2.5) main.push(main[0]);

  // 都市路線（站距短，班次通常也多）
  const urban = median <= 3.2 ? 1 : 0;
  lines.push([label, category(l.line_name, company), company >= 1 && company <= 6 ? 0 : company, urban, seqs.filter((s) => s.length >= 2)]);
}

// 免費版資料沒有新幹線的車站：新幹線的站幾乎都跟 JR 在來線同名，用站名找座標補上
// （只有新幹線才停的站，例如新富士、岐阜羽島，找不到就跳過，不影響時間估算）
const SHINKANSEN = {
  東海道新幹線: '東京 品川 新横浜 小田原 熱海 三島 新富士 静岡 掛川 浜松 豊橋 三河安城 名古屋 岐阜羽島 米原 京都 新大阪',
  山陽新幹線: '新大阪 新神戸 西明石 姫路 相生 岡山 新倉敷 福山 新尾道 三原 東広島 広島 新岩国 徳山 新山口 厚狭 新下関 小倉 博多',
  九州新幹線: '博多 新鳥栖 久留米 筑後船小屋 新大牟田 新玉名 熊本 新八代 新水俣 出水 川内 鹿児島中央',
  東北新幹線: '東京 上野 大宮 小山 宇都宮 那須塩原 新白河 郡山 福島 白石蔵王 仙台 古川 くりこま高原 一ノ関 水沢江刺 北上 新花巻 盛岡 いわて沼宮内 二戸 八戸 七戸十和田 新青森',
  北海道新幹線: '新青森 奥津軽いまべつ 木古内 新函館北斗',
  上越新幹線: '大宮 熊谷 本庄早稲田 高崎 上毛高原 越後湯沢 浦佐 長岡 燕三条 新潟',
  北陸新幹線: '高崎 安中榛名 軽井沢 佐久平 上田 長野 飯山 上越妙高 糸魚川 黒部宇奈月温泉 富山 新高岡 金沢 小松 加賀温泉 芦原温泉 福井 越前たけふ 敦賀',
  西九州新幹線: '武雄温泉 嬉野温泉 新大村 諫早 長崎',
};
const stationsByName = new Map();
st.forEach((s, i) => {
  if (!stationsByName.has(s[0])) stationsByName.set(s[0], []);
  stationsByName.get(s[0]).push(i);
});
for (const [name, list] of Object.entries(SHINKANSEN)) {
  const seq = [];
  let prev = null;
  for (const stop of list.split(' ')) {
    const cands = stationsByName.get(stop);
    if (!cands) continue;
    // 同名車站（例如福島縣的福島和大阪的福島）選離上一站最近的
    const pick = prev === null ? cands[0] : cands.reduce((x, y) => (km(pts[y], prev) < km(pts[x], prev) ? y : x));
    if (prev && km(pts[pick], prev) > 250) continue;
    pts.push(pts[pick]);
    st.push([stop, st[pick][1], st[pick][2], st[pick][3]]);
    seq.push(st.length - 1);
    prev = pts[pick];
  }
  lines.push([name, 0, 0, 0, [seq]]);
  console.log(name, seq.length, '站');
}

// 走路可以轉乘的鄰近車站（不同群組、450 公尺內）
const cell = 0.01;
const grid = new Map();
pts.forEach((p, i) => {
  const k = `${Math.floor(p.lat / cell)},${Math.floor(p.lng / cell)}`;
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(i);
});
const near = [];
const seen = new Set();
pts.forEach((p, i) => {
  const [y, x] = [Math.floor(p.lat / cell), Math.floor(p.lng / cell)];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      for (const j of grid.get(`${y + dy},${x + dx}`) ?? []) {
        if (j <= i || st[i][3] === st[j][3]) continue;
        const m = Math.round(km(p, pts[j]) * 1000);
        if (m > 450) continue;
        const key = `${Math.min(st[i][3], st[j][3])}-${Math.max(st[i][3], st[j][3])}`;
        if (seen.has(key)) continue;
        seen.add(key);
        near.push(i, j, m);
      }
});

const out = { v: 1, source: '駅データ.jp（2018-03-30）', lines, st, near };
writeFileSync(new URL('../public/rail.json', import.meta.url), JSON.stringify(out));
console.log(`路線 ${lines.length}、車站 ${st.length}、步行轉乘 ${near.length / 3}`);
