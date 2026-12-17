import { useStore } from './store';
import { useUI, type Route } from './ui';

/**
 * 第一次使用的導覽：一步步框出畫面上的東西，會跟著換頁。
 * target 依序找，第一個找得到的就框起來；都找不到就把說明放在畫面中間。
 */
export interface TourStep {
  route?: Route;
  target?: string[];
  kicker?: string;
  title: string;
  body: string;
}

export const TOUR: TourStep[] = [
  {
    route: 'explore',
    kicker: '歡迎',
    title: '從想去哪，到每天怎麼走',
    body: '這是規劃日本自由行的 App：挑景點、整理遊記、自動排行程，出發後還能一路導航。花一分鐘看看怎麼用。',
  },
  {
    route: 'explore',
    target: ['.ex-months'],
    kicker: '探索',
    title: '先選幾月出發',
    body: '地圖會標出那個月的季節亮點，例如 1 月的樹冰、4 月的櫻花，幫你決定去哪一區。',
  },
  {
    route: 'explore',
    target: ['.explore [aria-label^="關西"]', '.explore svg'],
    kicker: '探索',
    title: '點地方，再點城市',
    body: '每個城市都整理好必去景點、適合的季節和建議天數。看到喜歡的按愛心，就會收進你的清單。',
  },
  {
    route: 'explore',
    target: ['.ex-find'],
    kicker: '探索',
    title: '直接搜尋也可以',
    body: '輸入城市或景點的名字，連平假名也找得到；地圖上沒有的，可以請 AI 幫你找。',
  },
  {
    route: 'collect',
    target: ['.paste', '.add-bar'],
    kicker: '收集',
    title: '看到好遊記，丟進來',
    body: '貼 Dcard、部落格的連結，或直接傳截圖，AI 會把文章裡提到的景點整理出來。',
  },
  {
    route: 'collect',
    target: ['.triage', '.intro .route li:nth-child(2)', '.terminal'],
    kicker: '收集',
    title: '一張張決定去不去',
    body: '整理出來的景點會變成卡片，看照片和網友怎麼說，分成必去、可去或不去。上面會顯示天數塞不塞得下。',
  },
  {
    route: 'spots',
    target: ['.view.spots .modes'],
    kicker: '景點',
    title: '收藏的都在這裡',
    body: '用列表或地圖看所有景點，可以隨時改成必去、可去，也能一鍵匯出到 Google 地圖。',
  },
  {
    route: 'plan',
    target: ['.plan-start .primary', '.plan-tabs', '.view.itinerary .terminal', '.view.itinerary'],
    kicker: '行程',
    title: '自動排好每一天',
    body: '把必去、可去排進每天，同一區的放在同一天，估好交通時間和疲勞度，還會建議住哪一區。排好後都能自己調整。',
  },
  {
    route: 'plan',
    target: ['.top .gear'],
    kicker: '設定',
    title: '密碼、花費和備份',
    body: 'AI 要用的密碼、這個月用了多少、匯出備份都在設定。想再看一次這個教學，也在設定裡。',
  },
  {
    route: 'explore',
    kicker: '準備好了',
    title: '先去挑幾個想去的地方吧',
    body: '出發那幾天，底下會多一個「今天」分頁，打開就知道現在該去哪、怎麼走。',
  },
];

const DONE = 'trip-tour-done';

export function startTour() {
  useUI.setState({ tourStep: 0, installOpen: false });
}

export function endTour() {
  try {
    localStorage.setItem(DONE, '1');
  } catch {
    /* 存不了就算了 */
  }
  useUI.setState({ tourStep: null });
}

const done = () => {
  try {
    return !!localStorage.getItem(DONE);
  } catch {
    return true;
  }
};

/**
 * 第一次打開、還沒有自己的景點：等其他視窗（加入主畫面、輸入密碼、旅行設定）都關了再開始。
 * 已經在用的人不打擾，要看可以從設定打開。
 */
export function setupTour() {
  if (done()) return;
  let tries = 0;
  const begin = () => {
    const ui = useUI.getState();
    const mine = useStore.getState().spots.some((s) => s.source !== 'sample');
    if (mine || ui.job || ui.tourStep !== null) return;
    if (ui.installOpen || ui.keyOpen || ui.tripSheet || document.querySelector('dialog[open]')) {
      if (++tries < 120) setTimeout(begin, 1000);
      return;
    }
    startTour();
  };
  // 比「加入主畫面」晚一點，讓它先決定要不要跳出來
  setTimeout(begin, 2600);
}
