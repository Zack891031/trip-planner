# 架到自己的伺服器（Hetzner + Nginx）

讓朋友用這個 App，**Claude 金鑰只放在伺服器上**，每個朋友拿一組自己的密碼，各自有每月額度。

## 會吃多少資源

| | 用量 |
|---|---|
| 硬碟 | 網頁約 2 MB＋程式碼約 3 MB＋用量紀錄（幾 KB） |
| 記憶體 | 轉送程式平常 40~60 MB（systemd 限制最多 160 MB） |
| CPU | 幾乎是 0：排行程、算路線、預算都在朋友的手機上算，伺服器只負責轉送 AI 請求 |
| 網路 | 第一次打開約 1 MB（之後在手機上有快取）；每次 AI 請求幾十 KB，傳截圖會到幾 MB |

**不用**在伺服器上 `npm install` 或建置：GitHub Actions 已經建置好，伺服器只下載成品。

## 需要的東西

- Nginx（已經有了）
- Node.js 20 以上：`node -v` 查。沒有或太舊的話：

  ```bash
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt-get install -y nodejs
  ```

  用 nvm 裝在家目錄的不行（systemd 服務看不到家目錄），要裝在系統裡（`/usr/bin/node`）。
- 一個網域或子網域（例如 `trip.你的網域`），DNS 指到這台伺服器。也可以掛在現有網站的 `/trip/` 底下。
- 一把**新的** Claude API 金鑰，專門給這個用：到 [Claude Console](https://platform.claude.com/settings/keys) 建立，
  並在 Console 的 Limits 設每月花費上限（雙重保險，就算轉送程式出問題也不會爆掉）。

## 安裝（第一次，大約 10 分鐘）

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

3. 安裝轉送程式並啟動：

   ```bash
   sudo cp /opt/trip-planner/deploy/trip-planner-proxy.service /etc/systemd/system/
   sudo install -m 755 /opt/trip-planner/deploy/trip-users /usr/local/bin/trip-users
   sudo systemctl daemon-reload
   sudo systemctl enable --now trip-planner-proxy
   ```

   檢查：`curl http://127.0.0.1:8787/api/health` 要看到 `{"ok":true,"mode":"proxy"}`。
   如果 `which node` 不是 `/usr/bin/node`，先改 service 檔裡的 `ExecStart`。

4. 下載網頁：

   ```bash
   sudo bash /opt/trip-planner/deploy/update.sh
   ```

5. 設定 Nginx：照 `deploy/nginx.conf.example` 改網域，然後

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d trip.你的網域
   ```

   一定要 HTTPS，手機才能「加到主畫面」當 App 用。

6. 用手機打開網址，進「設定」，AI 那一區應該會寫「這個網站的 AI 由伺服器提供」。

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

## 安全上做了什麼

- 金鑰只在伺服器上，不會傳到朋友的手機。
- 轉送程式只接受 App 自己會送的請求：只能用設定的模型、不能串流、只能用網頁讀取工具，不能拿這組金鑰去做別的事。
- 每人每分鐘最多 12 次請求；同一個 IP 15 分鐘內密碼錯 10 次就擋 15 分鐘。
- 密碼在伺服器上只存雜湊值。
- 服務用專用帳號執行，只能寫 `/var/lib/trip-planner`，記憶體和 CPU 都有上限，不會影響伺服器上其他系統。

## 出問題時

- 看紀錄：`sudo journalctl -u trip-planner-proxy -n 50`
- 設定頁顯示「密碼不對或伺服器連不上」：先 `curl http://127.0.0.1:8787/api/health`，再看 Nginx 的 `/api/` 有沒有設好。
- 大家都說「密碼錯太多次」：Nginx 沒設 `proxy_set_header X-Real-IP $remote_addr;`，所有人都被當成同一個 IP。
- 用量紀錄在 `/var/lib/trip-planner/usage.json`，跟 Claude Console 的帳單可能有幾毛錢的差異，以 Console 為準。
