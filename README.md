# 旅行規劃（日本自由行）

把在 Dcard、PTT、部落格看到的旅遊文章貼進來，AI 幫你找出文中的景點，再用滑卡片的方式分成「必去 / 可去 / 不去」，最後在地圖上看分布。

## 目前功能（第一階段）

- **文章 → 景點**：三種加入方式，Claude 萃取景點、餐廳、店家，附上文章原句、建議停留時間、預約與公休提醒。
  - **貼連結**：先用 Jina Reader（r.jina.ai）讀網頁，讀不到再由 Claude 的 web_fetch 讀；都被擋下時建議改傳截圖。Android 可以從 Dcard 等 App 直接「分享」到本 App（PWA share target）；iOS 用「拷貝連結」→「貼上」。
  - **傳截圖**：適用任何 App（Dcard、小紅書、IG）。長截圖會自動切段，再交給 Claude 看圖萃取。截圖不會保存。
  - **貼全文**：電腦上最穩定。
- **跨文章合併**：同一個地點在多篇文章出現會自動合併，並顯示「N 篇文章推薦」。
- **滑卡片分類**：左滑不去、右滑必去、按「可去」；鍵盤 ← ↓ → 也可以，支援復原。
- **清單**：依城市 → 區域分組，一眼看出哪些可以排同一天。
- **周邊推薦**：依必去景點，請 AI 推薦順路值得去的地方。
- **地圖**：依分類上色，可篩選；座標會自動用 OpenStreetMap 資料核對。
- **Google 地圖**：每個景點可「在 Google 地圖開啟」或「搭車導航」（從目前位置）；每個區域可「步行串連」成一條多點路線；可匯出 KML 檔匯入「Google 我的地圖」，手機 Google 地圖 App 就看得到整份清單。全部使用免費的 Maps URLs，不需要 Google 金鑰。
- **AI 花費**：依每次回應的 token 用量和官方定價換算台幣，顯示每篇文章、本月與累計花費。
- **PWA**：可加到手機主畫面；看過的地圖離線也能看。
- **備份**：匯出 / 匯入 JSON。

## 使用前準備

1. 到 [Claude Console](https://platform.claude.com/settings/keys) 建立 API 金鑰（需儲值，一篇文章約台幣 1~5 元）。
2. 打開 App →「設定」→ 貼上金鑰。金鑰只存在你這台裝置的瀏覽器。

## 開發

```bash
npm install
npm run dev
```

推到 GitHub 的 `main` 分支後，`.github/workflows/deploy.yml` 會自動發佈到 GitHub Pages（需在 repo 的 Settings → Pages 把 Source 設為 GitHub Actions）。

## 技術

Vite + React + TypeScript、zustand（資料存在 localStorage）、Leaflet + OpenStreetMap、Claude API（`@anthropic-ai/sdk`，結構化輸出）、vite-plugin-pwa。

## 下一步（規劃中）

1. 把必去 / 可去景點依區域分到每一天，排出順序（含交通時間、營業時間檢查）
2. 每日疲勞指數與節奏調整（悠閒 / 標準 / 特種兵）
3. 住宿區域建議
4. 機票時間帶入第一天與最後一天
