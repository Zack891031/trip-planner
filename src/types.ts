import type { Photo } from './photos';
import type { Mode, Transport } from './plan/transport';

export type Status = 'unsorted' | 'must' | 'maybe' | 'skip';
export type Pace = 'relaxed' | 'normal' | 'packed';

export const CATEGORIES = ['景點', '寺社', '自然', '購物', '美食', '咖啡甜點', '體驗', '夜景', '其他'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Mention {
  articleId: string;
  quote: string;
  /** 作者怎麼評價（好壞都寫），例如「人超多，建議 8 點前到」 */
  take?: string;
}

export interface Spot {
  id: string;
  nameZh: string;
  nameJa: string;
  city: string;
  area: string;
  category: Category;
  summary: string;
  /** 具體看點 2~3 個 */
  highlights?: string[];
  /** 小撇步：怎麼去、從哪進、吃什麼、避開人潮 */
  tips?: string[];
  /** 門票或大約花費 */
  ticket?: string | null;
  /** 預算用：使用者自己填的門票（日圓，每人）；沒填就從 ticket 文字裡找 */
  ticketYen?: number | null;
  stayMinutes: number;
  reservation: string | null;
  closedDays: string | null;
  bestTime: string | null;
  /** 營業時間，例如「9:00-17:00」；舊資料沒有 */
  openHours?: string | null;
  lat: number;
  lng: number;
  /** ai = 座標為 AI 估計；verified = 已用地圖資料核對；manual = 使用者手動確認 */
  geo: 'ai' | 'verified' | 'manual';
  /** 已嘗試用地圖資料核對過（不論成功與否） */
  geoChecked?: boolean;
  mentions: Mention[];
  status: Status;
  /** explore = 從「探索」地圖加入的內建景點；search = 在探索裡搜尋、請 AI 找到的 */
  source: 'article' | 'nearby' | 'sample' | 'explore' | 'search';
  /** 周邊推薦：是哪個必去景點附近 */
  nearOf?: string;
  walkMinutes?: number;
  /** 維基百科照片；null = 找過但沒有，undefined = 還沒找 */
  photo?: Photo | null;
  /** 更多照片（維基共享資源，景點附近拍的）；undefined = 還沒找 */
  gallery?: Photo[];
  note?: string;
  createdAt: number;
}

export interface Article {
  id: string;
  title: string;
  url?: string;
  text: string;
  /** link = 從網址讀取；images = 截圖；text = 貼上全文 */
  kind?: 'text' | 'link' | 'images';
  /** 網址是由哪個方式讀到的 */
  fetchedBy?: 'jina' | 'claude';
  imageCount?: number;
  /** 這篇文章累計的 AI 花費（美元，含重試） */
  costUsd?: number;
  addedAt: number;
  extractedAt?: number;
  spotCount?: number;
  error?: string;
}

/** 機票：降落、起飛的機場和時間（HH:MM）；還沒訂就整個空著 */
export interface Flight {
  /** 去程降落的機場代碼 */
  in?: string;
  /** 回程起飛的機場代碼 */
  out?: string;
  land?: string;
  takeoff?: string;
}

export interface Trip {
  name: string;
  /** 使用者自己改過名稱；沒改過就依目的地和天數自動命名 */
  nameCustom?: boolean;
  /** 已經走過「建立旅行」；舊資料有景點的視為已建立 */
  setup?: boolean;
  /** 目的地，例如「關西」 */
  region?: string;
  /** 天數還沒決定：先用 days 估算，容量條改成顯示「建議幾天」 */
  daysTbd?: boolean;
  /** 已經訂好的機票；有填時間的話，arriveTime、leaveTime 由它換算 */
  flight?: Flight;
  startDate: string;
  days: number;
  pace: Pace;
  /** 第一天幾點開始玩（落地、到飯店放行李之後），HH:MM */
  arriveTime: string;
  /** 最後一天幾點要結束（出發去機場），HH:MM */
  leaveTime: string;
  /** 沒有機票時，想從哪個機場進出；空白 = 依景點自動判斷（有機票時以 flight 為準） */
  airport?: string;
  /** 交通方式偏好；舊資料沒有 */
  transport?: Transport;
  /** 預算估算的偏好 */
  budget?: BudgetPrefs;
}

/** 住宿等級：平價（商務旅館）、舒適（一般飯店）、高級 */
export type HotelLevel = 'budget' | 'mid' | 'high';
/** 吃的預算：省錢、一般、享受 */
export type FoodLevel = 'save' | 'mid' | 'rich';
export interface BudgetPrefs {
  hotel: HotelLevel;
  food: FoodLevel;
  /** 機票（台幣，每人來回含稅） */
  flightTwd?: number | null;
  /** 購物、其他（台幣，每人） */
  shoppingTwd?: number | null;
}

/** 行程：每天依序排列的景點 id */
export interface Plan {
  days: string[][];
  builtAt: number;
  /** 排程當下的旅行設定，用來提示「設定改了，要不要重排」 */
  key: string;
  /** 使用者手動指定的交通方式，key 是「起點 id>終點 id」 */
  legModes?: Record<string, Mode>;
  /** 固定在某一天的景點（id → 第幾天，從 0 算）：重新排也不會被移走 */
  pins?: Record<string, number>;
  /** 行程已經考慮過的景點和當時的分類；分類變了或新加的才需要重新安排 */
  known?: Record<string, Status>;
  /** 自動更新改了什麼，顯示在行程頁上方 */
  changes?: PlanChange[];
}

export interface PlanChange {
  text: string;
  at: number;
  /** 跟哪一天有關（點了可以跳過去） */
  day?: number;
  /** 跟哪個景點有關：同一個景點只留最新一筆 */
  spot?: string;
  /** 這筆是「排進去」：馬上又被拿掉（例如分類後按復原）就兩筆一起拿掉 */
  added?: boolean;
  removed?: boolean;
}

export interface Settings {
  apiKey: string;
  /** 架在自己伺服器上時，朋友給的密碼（金鑰在伺服器） */
  serverPassword?: string;
  model: string;
  /** 用 Jina Reader 讀取網址（會把文章網址送到 r.jina.ai） */
  useJina: boolean;
  /** 美元兌台幣匯率 */
  usdTwd: number;
  /** 日圓兌台幣匯率 */
  jpyTwd: number;
  /** 從維基百科抓景點照片（會把景點名稱送到 wikipedia.org） */
  photos: boolean;
  /** 架在自己伺服器上時：把必去、可去的地點分享給一起用的人（只有地點，不含文章原句、日期、筆記）；預設開 */
  share?: boolean;
}

export const STATUS_LABEL: Record<Status, string> = {
  unsorted: '未分類',
  must: '必去',
  maybe: '可去',
  skip: '不去',
};

export const PACE_LABEL: Record<Pace, string> = {
  relaxed: '悠閒（一天 2~3 個點）',
  normal: '標準（一天 4~5 個點）',
  packed: '特種兵（能塞就塞）',
};
