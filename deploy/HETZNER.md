# 架到自己的伺服器（Hetzner）

讓朋友用這個 App，**Claude 金鑰只放在伺服器上**，每個朋友拿一組自己的密碼，各自有每月額度。

這份說明以 **Cloudflare Tunnel** 為主（伺服器主動連出去給 Cloudflare，不用開 80/443、不用裝 Nginx）。
伺服器前面是 Nginx 的話，看最後一節。

```
朋友的手機 ──https──▶ Cloudflare ──Tunnel──▶ 伺服器 127.0.0.1:8787（server/proxy.mjs）
                                                 ├─ 網頁檔案 /var/www/trip-planner
                                                 └─ /api/ → 加上金鑰 → Claude API
```

## 會吃多少資源

| | 用量 |
|---|---|
| 硬碟 | 網頁約 2 MB＋程式碼約 3 MB＋用量紀錄（幾 KB） |
| 記憶體 | 平常 40~60 MB（systemd 限制最多 160 MB） |
| CPU | 幾乎是 0：排行程、算路線、預算都在朋友的手機上算，伺服器只負責轉送 AI 請求 |
| 網路 | 第一次打開約 1 MB（之後手機有快取、Cloudflare 也會快取）；每次 AI 請求幾十 KB |

**不用**在伺服器上 `npm install` 或建置：GitHub Actions 已經建置好，伺服器只下載成品（`site.tgz`）。

## 需要的東西

- Node.js 20 以上：`node -v` 查。沒有或太舊的話：

  ```bash
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt-get install -y nodejs
  ```

  用 nvm 裝在家目錄的不行（systemd 服務看不到家目錄），要裝在系統裡（`/usr/bin/node`）。
- 已經在跑的 Cloudflare Tunnel（`cloudflared`），和一個在 Cloudflare 上的網域。
- 8787 port 沒被占用：`sudo ss -ltnp | grep 8787` 沒有輸出就可以。被占用的話，service 檔的 `PORT` 和下面的 Tunnel 設定一起改。
- 一把**新的** Claude API 金鑰，專門給這個用：到 [Claude Console](https://platform.claude.com/settings/keys) 建立，
  並在 Console 的 Limits 設每月花費上限（雙重保險，就算轉送程式出問題也不會爆掉）。

## 安裝（第一次）

1. 下載程式碼、建立專用帳號：

   ```bash
   sudo git clone https://github.com/Zack891031/trip-planner.git /opt/trip-planner
   ```

   ```bash
   sudo useradd --system --no-create-home --shell /usr/sbin/nologin tripplanner
   ```

2. 放金鑰（只有 root 讀得到）：

   ```bash
   sudo install -m 600 /dev/null /etc/trip-planner.env
   sudo nano /etc/trip-planner.env
   ```

   內容一行：`ANTHROPIC_API_KEY=sk-ant-...`

3. 下載網頁：

   ```bash
   sudo bash /opt/trip-planner/deploy/update.sh
   ```

4. 安裝轉送程式並啟動：

   ```bash
   sudo cp /opt/trip-planner/deploy/trip-planner-proxy.service /etc/systemd/system/
   sudo install -m 755 /opt/trip-planner/deploy/trip-users /usr/local/bin/trip-users
   sudo systemctl daemon-reload
   sudo systemctl enable --now trip-planner-proxy
   ```

   檢查：`curl http://127.0.0.1:8787/api/health` 要看到 `{"ok":true,"mode":"proxy"}`，
   `curl -sI http://127.0.0.1:8787/` 要看到 `200`。
   如果 `which node` 不是 `/usr/bin/node`，先改 service 檔裡的 `ExecStart`。

5. 在 Cloudflare Tunnel 加一個網址，指到 `http://localhost:8787`：

   - **在 Cloudflare 網站上管理的 Tunnel**（裝的時候用 `cloudflared service install <token>`）：
     Cloudflare 後台 → Zero Trust → Networks → Tunnels → 選你的 tunnel → Public Hostname（或 Published application routes）→ 新增：
     子網域 `trip`、網域選你的、Service 選 `HTTP`、URL 填 `localhost:8787`。DNS 會自動建好。
   - **用設定檔管理的 Tunnel**（`/etc/cloudflared/config.yml` 裡有 `ingress:`）：在最後那行 `- service: http_status:404` **之前**加上

     ```yaml
       - hostname: trip.你的網域
         service: http://localhost:8787
     ```

     然後 `cloudflared tunnel route dns <tunnel 名稱> trip.你的網域`、`sudo systemctl restart cloudflared`。

   HTTPS 由 Cloudflare 處理，手機可以直接「加到主畫面」當 App 用。

6. 用手機打開 `https://trip.你的網域`，進「設定」，AI 那一區應該會寫「這個網站的 AI 由伺服器提供」。

## 新增朋友

```bash
sudo trip-users add 小明
```

會印出一組密碼（例如 `k7mq-4xra-9vtd`），**只會顯示這一次**，直接傳給朋友。
朋友第一次用到 AI（加文章、找附近景點）時會被要求輸入密碼，之後就記在他的手機裡。

- 預設每人每月 5 美元（約台幣 160 元，大概可以整理 50~150 篇文章），用完當月就不能再用 AI，下個月自動恢復。
  改上限：`sudo trip-users limit 小明 10`，不限：`sudo trip-users limit 小明 none`
- 看大家用了多少：`sudo trip-users list`
- 密碼外流：`sudo trip-users reset 小明`（給新密碼，舊的立刻失效）
- 不讓他用了：`sudo trip-users remove 小明`

改完都不用重開。

## 更新到最新版

```bash
sudo bash /opt/trip-planner/deploy/update.sh
```

（推到 GitHub 後，等 Actions 跑完、GitHub Pages 更新了再執行。）朋友下次打開 App 會自動換新版。

## 「大家也去」（大家收藏的地點）

用同一台伺服器的人，標成必去、可去的地點會合併起來，出現在探索城市頁的「大家也去」。

- 存在 `/var/lib/trip-planner/places.json`，每個人一份清單，用名字的雜湊當 key（檔案裡不直接寫名字）。每次同步都整份換掉，拿掉的地點不留紀錄。
- 只存地點和 AI 寫的介紹、AI 轉述的評價；**不存**文章原句、旅行日期、筆記。
- 至少 2 個不同的人收藏才會顯示（人少時看到「1 人收藏」就猜得到是誰）。要改的話在 service 檔加 `Environment=MIN_SHARE=3`。
- 每個人可以在 App 的「設定」關掉分享，關掉後他的清單會從伺服器上拿掉。

## 安全上做了什麼

- 金鑰只在伺服器上，不會傳到朋友的手機。
- 轉送程式只接受 App 自己會送的請求：只能用設定的模型、不能串流、只能用網頁讀取工具，不能拿這組金鑰去做別的事。
- 每人每分鐘最多 12 次請求；同一個 IP 15 分鐘內密碼錯 10 次就擋 15 分鐘。
- 密碼在伺服器上只存雜湊值。
- 只聽 127.0.0.1，外面只能經過 Cloudflare Tunnel 連進來。
- 服務用專用帳號執行，只能寫 `/var/lib/trip-planner`，記憶體和 CPU 都有上限，不會影響伺服器上其他系統。
- Cloudflare 免費方案 100 秒沒回應就會斷線（524），讀長文章常超過這個時間；轉送程式會先回應、每 15 秒送一個空白保持連線，所以不會被斷。

## 出問題時

- 看紀錄：`sudo journalctl -u trip-planner-proxy -n 50`
- 打開網址是 Cloudflare 的錯誤頁（502/1033）：Tunnel 連不到 8787，先 `curl http://127.0.0.1:8787/api/health`，再檢查 Tunnel 的 Service 是不是 `http://localhost:8787`。
- 大家都說「密碼錯太多次」：service 檔的 `IP_HEADER` 跟前面的架構不符（Cloudflare 用 `cf-connecting-ip`，Nginx 用 `x-real-ip`）。
- 用量紀錄在 `/var/lib/trip-planner/usage.json`，跟 Claude Console 的帳單可能有幾毛錢的差異，以 Console 為準。

## 改用 Nginx（伺服器前面是 Nginx 時）

1. service 檔刪掉 `WEB_DIR` 和 `IP_HEADER` 那兩行（網頁交給 Nginx，IP 用 Nginx 設的 `X-Real-IP`）。
2. 照 `deploy/nginx.conf.example` 設定（子網域或掛在 `/trip/` 底下都可以），然後

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d trip.你的網域
   ```
