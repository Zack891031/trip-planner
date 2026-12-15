/** 住宿候選：日本常見的住宿區域（大多是車站周邊，飯店集中、交通方便） */
export interface Stay {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** 拿去 Google 地圖、訂房網站搜尋用的關鍵字 */
  search: string;
  pros?: string;
  cons?: string;
  /** 有直達交通的機場代碼 */
  direct?: string[];
  /** 不是預先整理的區域，而是依當天景點算出來的位置 */
  dynamic?: boolean;
}

export interface Airport {
  code: string;
  name: string;
  /** 只有國內線（從台灣出發不會用到，不自動選） */
  domestic?: boolean;
  /** 到市區大約幾分鐘（換算第一天幾點能開始玩、最後一天幾點要出發） */
  toCity: number;
  lat: number;
  lng: number;
}

export const AIRPORTS: Airport[] = [
  { code: 'KIX', name: '關西機場', toCity: 75, lat: 34.4347, lng: 135.244 },
  { code: 'ITM', name: '伊丹機場', toCity: 30, lat: 34.7855, lng: 135.4382, domestic: true },
  { code: 'NRT', name: '成田機場', toCity: 75, lat: 35.772, lng: 140.3929 },
  { code: 'HND', name: '羽田機場', toCity: 40, lat: 35.5494, lng: 139.7798 },
  { code: 'FUK', name: '福岡機場', toCity: 20, lat: 33.5859, lng: 130.451 },
  { code: 'CTS', name: '新千歲機場', toCity: 60, lat: 42.7752, lng: 141.6923 },
  { code: 'NGO', name: '中部機場', toCity: 45, lat: 34.8584, lng: 136.8054 },
  { code: 'OKA', name: '那霸機場', toCity: 20, lat: 26.1958, lng: 127.6459 },
  { code: 'HIJ', name: '廣島機場', toCity: 50, lat: 34.4361, lng: 132.9194 },
  { code: 'KMQ', name: '小松機場', toCity: 45, lat: 36.3946, lng: 136.4065 },
  { code: 'SDJ', name: '仙台機場', toCity: 30, lat: 38.1397, lng: 140.917 },
];

export const HUBS: Stay[] = [
  // 京都
  { id: 'kyoto-st', name: '京都車站', search: '京都駅', lat: 34.9858, lng: 135.7588, direct: ['KIX'], pros: 'JR、地鐵、巴士總站都在這裡，HARUKA 直達關西機場，去大阪、奈良也快', cons: '晚上周邊比較安靜，去東山、嵐山要再搭車' },
  { id: 'kawaramachi', name: '四條河原町・烏丸', search: '四条河原町', lat: 35.0037, lng: 135.765, pros: '京都最熱鬧的地方，吃飯逛街方便，走路到錦市場、祇園；阪急直達大阪梅田', cons: '去機場要先到京都車站轉車' },
  { id: 'gion', name: '祇園・東山', search: '祇園四条', lat: 35.003, lng: 135.7755, pros: '一早走路去八坂神社、清水寺，避開人潮；晚上的街景很有氣氛', cons: '房價偏高，搭車去京都車站要轉' },
  { id: 'arashiyama', name: '嵐山', search: '嵐山', lat: 35.013, lng: 135.679, pros: '一早就能走竹林、渡月橋，幾乎沒人；溫泉旅館不少', cons: '離市區遠，去其他地方都要 30 分鐘以上' },
  // 大阪
  { id: 'umeda', name: '梅田（大阪站）', search: '梅田', lat: 34.7025, lng: 135.4959, direct: ['KIX', 'ITM'], pros: 'JR、阪急、阪神、地鐵交會，去京都、神戶、環球影城都快；百貨公司多', cons: '車站很大，第一次去容易迷路' },
  { id: 'namba', name: '難波・心齋橋', search: '難波', lat: 34.668, lng: 135.5013, direct: ['KIX'], pros: '南海電鐵直達關西機場，道頓堀、黑門市場走路就到，吃的最多', cons: '去京都比較遠（約 1 小時），晚上人多比較吵' },
  { id: 'tennoji', name: '天王寺', search: '天王寺', lat: 34.6466, lng: 135.5138, direct: ['KIX'], pros: 'HARUKA 有停，往奈良也方便；房價通常比梅田、難波便宜', cons: '周邊好逛的地方比較少' },
  { id: 'usj', name: '環球影城周邊', search: 'ユニバーサルシティ', lat: 34.6654, lng: 135.4323, direct: ['KIX'], pros: '走路就到 USJ，可以早上第一批入園、晚上玩到閉園', cons: '去其他地方都要轉車，只適合玩 USJ 前後住' },
  { id: 'shin-osaka', name: '新大阪', search: '新大阪', lat: 34.7334, lng: 135.5002, pros: '新幹線車站，往東京、廣島最方便；房價較低', cons: '周邊沒什麼好逛' },
  { id: 'nara', name: '奈良市區', search: '近鉄奈良', lat: 34.684, lng: 135.827, pros: '一早餵鹿、逛東大寺，人少很多', cons: '晚上很早就安靜了，吃飯選擇少' },
  { id: 'sannomiya', name: '神戶三宮', search: '三宮', lat: 34.6946, lng: 135.1955, pros: '去北野異人館、港區、看夜景都近，往有馬溫泉也方便', cons: '去京都要 1 小時以上' },
  // 東京
  { id: 'shinjuku', name: '新宿', search: '新宿', lat: 35.6909, lng: 139.7003, direct: ['NRT', 'HND'], pros: '交通樞紐，往河口湖、箱根的巴士和電車都從這出發；吃的很多', cons: '車站很大容易迷路，歌舞伎町一帶晚上較亂' },
  { id: 'shibuya', name: '澀谷', search: '渋谷', lat: 35.658, lng: 139.7016, direct: ['NRT', 'HND'], pros: '逛街、咖啡廳多，往原宿、表參道、橫濱都方便', cons: '人潮很多，房價偏高' },
  { id: 'ikebukuro', name: '池袋', search: '池袋', lat: 35.7295, lng: 139.7109, pros: '房價比新宿、澀谷便宜，購物方便', cons: '離淺草、台場等東邊景點較遠' },
  { id: 'ueno', name: '上野', search: '上野', lat: 35.7138, lng: 139.7773, direct: ['NRT'], pros: 'Skyliner 直達成田機場，阿美橫町、上野公園就在旁邊，去淺草很近', cons: '晚上比較早安靜' },
  { id: 'tokyo-st', name: '東京車站・日本橋', search: '東京駅', lat: 35.6812, lng: 139.7671, direct: ['NRT', 'HND'], pros: '新幹線和 N\'EX 都在這裡，去輕井澤、京都等地最方便', cons: '晚上商業區比較冷清' },
  { id: 'ginza', name: '銀座', search: '銀座', lat: 35.6717, lng: 139.765, direct: ['HND'], pros: '逛街、美食走路就到，去築地、豐洲很近', cons: '房價偏高' },
  { id: 'asakusa', name: '淺草', search: '浅草', lat: 35.7119, lng: 139.7967, direct: ['NRT', 'HND'], pros: '下町氣氛，晚上淺草寺人少很漂亮；都營淺草線直通成田、羽田', cons: '去新宿、澀谷要 30 分鐘以上' },
  { id: 'shinagawa', name: '品川', search: '品川', lat: 35.6285, lng: 139.7388, direct: ['HND'], pros: '京急直達羽田機場，新幹線也有停', cons: '周邊好逛的地方比較少' },
  { id: 'maihama', name: '舞濱（迪士尼）', search: '舞浜', lat: 35.6365, lng: 139.8838, direct: ['HND', 'NRT'], pros: '走路或搭單軌就到迪士尼，早上入園方便', cons: '去市區要 30 分鐘以上，只適合玩迪士尼前後住' },
  { id: 'yokohama', name: '橫濱', search: '横浜駅', lat: 35.4657, lng: 139.6223, direct: ['HND'], pros: '港未來夜景、中華街都近，往鎌倉方便', cons: '去東京市區要 30 分鐘以上' },
  { id: 'hakone', name: '箱根湯本', search: '箱根湯本', lat: 35.2326, lng: 139.105, pros: '溫泉旅館多，可以泡湯放鬆', cons: '熱門旅館要提早訂，晚餐常包在房價裡' },
  { id: 'kawaguchiko', name: '河口湖', search: '河口湖駅', lat: 35.4985, lng: 138.769, pros: '看富士山最好的據點，很多房間看得到富士山', cons: '交通班次少，晚上很早就安靜了' },
  // 其他城市
  { id: 'hakata', name: '博多車站', search: '博多駅', lat: 33.5902, lng: 130.4207, direct: ['FUK'], pros: '地鐵到福岡機場只要 5 分鐘，新幹線、巴士都在這裡', cons: '晚上逛街要去天神、中洲' },
  { id: 'tenjin', name: '天神・中洲', search: '天神', lat: 33.5914, lng: 130.3989, direct: ['FUK'], pros: '逛街、屋台都在附近，晚上最熱鬧', cons: '去其他縣市要先到博多車站' },
  { id: 'sapporo-st', name: '札幌車站', search: '札幌駅', lat: 43.0687, lng: 141.3508, direct: ['CTS'], pros: 'JR 直達新千歲機場，往小樽、旭川都方便', cons: '吃宵夜、逛街要到薄野' },
  { id: 'susukino', name: '薄野・大通', search: 'すすきの', lat: 43.0556, lng: 141.3532, pros: '拉麵、螃蟹、居酒屋都在這，晚上最熱鬧', cons: '去機場要先到札幌車站' },
  { id: 'otaru', name: '小樽', search: '小樽駅', lat: 43.1979, lng: 140.994, pros: '晚上運河點燈很漂亮，觀光客離開後很安靜', cons: '餐廳很早關門' },
  { id: 'nagoya-st', name: '名古屋車站', search: '名古屋駅', lat: 35.1709, lng: 136.8815, direct: ['NGO'], pros: '名鐵直達中部機場，新幹線也在這裡', cons: '逛街要到榮' },
  { id: 'sakae', name: '榮', search: '栄 名古屋', lat: 35.1696, lng: 136.9085, pros: '名古屋最熱鬧的商圈，美食多', cons: '去機場、新幹線要先到名古屋車站' },
  { id: 'naha', name: '那霸國際通', search: '国際通り', lat: 26.2155, lng: 127.6865, direct: ['OKA'], pros: '單軌電車直達機場，美食、伴手禮都集中在這', cons: '去北部景點要開車 1.5 小時以上' },
  { id: 'hiroshima-st', name: '廣島車站', search: '広島駅', lat: 34.3976, lng: 132.4754, direct: ['HIJ'], pros: '新幹線車站，往宮島、原爆圓頂都方便', cons: '晚上吃飯要去市中心' },
  { id: 'kanazawa-st', name: '金澤車站', search: '金沢駅', lat: 36.578, lng: 136.648, direct: ['KMQ'], pros: '新幹線車站，往兼六園、東茶屋街搭巴士很快', cons: '景點都要搭巴士' },
  { id: 'sendai-st', name: '仙台車站', search: '仙台駅', lat: 38.2601, lng: 140.8822, direct: ['SDJ'], pros: '仙台機場線直達，新幹線也在這裡', cons: '' },
  { id: 'takayama', name: '高山車站', search: '高山駅', lat: 36.1408, lng: 137.252, pros: '走路就到古街，往白川鄉的巴士從這裡出發', cons: '班次少，要先查好時間' },
];
