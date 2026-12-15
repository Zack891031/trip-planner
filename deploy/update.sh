#!/usr/bin/env bash
# 更新伺服器上的旅行規劃 App（第一次安裝也用這個）
#   sudo bash /opt/trip-planner/deploy/update.sh
#
# 1. 拉最新的程式碼（只用到 server/ 和 deploy/，不用 npm install）
# 2. 下載 GitHub Actions 已經建置好的網頁（site.tgz，約 1 MB），換掉 /var/www/trip-planner
# 3. 重開 AI 轉送程式
set -euo pipefail

REPO_DIR=${REPO_DIR:-/opt/trip-planner}
WEB_DIR=${WEB_DIR:-/var/www/trip-planner}
SITE_URL=${SITE_URL:-https://zack891031.github.io/trip-planner/site.tgz}

git -C "$REPO_DIR" pull --ff-only

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "$SITE_URL" -o "$tmp/site.tgz"
mkdir "$tmp/site"
tar xzf "$tmp/site.tgz" -C "$tmp/site"
test -f "$tmp/site/index.html"

# 先放好新的再換掉舊的，更新中途網站也不會壞掉
mkdir -p "$(dirname "$WEB_DIR")"
rm -rf "$WEB_DIR.new"
mv "$tmp/site" "$WEB_DIR.new"
chmod -R a+rX "$WEB_DIR.new"
if [ -d "$WEB_DIR" ]; then mv "$WEB_DIR" "$WEB_DIR.old"; fi
mv "$WEB_DIR.new" "$WEB_DIR"
rm -rf "$WEB_DIR.old"

if systemctl is-enabled --quiet trip-planner-proxy 2>/dev/null; then
  systemctl restart trip-planner-proxy
  sleep 1
  curl -fsS http://127.0.0.1:8787/api/health && echo
fi
echo "更新完成：$(date '+%F %T')"
