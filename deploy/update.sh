#!/usr/bin/env bash
# Builds what is checked out, updates the database and restarts. Run after every "git pull".
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
cd /opt/slate
set -a; . /etc/slate/env; set +a
case "$DATABASE_HOST$WEB_ORIGIN" in *NAME*|*REGION*) echo "Fill in /etc/slate/env first."; exit 1;; esac

as_slate() { sudo --preserve-env -u slate env HOME=/var/lib/slate COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "$@"; }
as_slate pnpm install --frozen-lockfile
as_slate env API_URL=http://127.0.0.1:5201 NODE_OPTIONS=--max-old-space-size=1536 pnpm build
as_slate node scripts/hosted.ts migrate

sed "s|SLATE_HOST|${WEB_ORIGIN#https://}|" deploy/Caddyfile > /etc/caddy/Caddyfile
systemctl enable --now slate-api slate-web
systemctl restart slate-api slate-web
systemctl reload caddy
echo "Running at $WEB_ORIGIN"
