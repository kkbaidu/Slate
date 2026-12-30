#!/usr/bin/env bash
# First-time setup of a new Ubuntu 24.04 server. Run from the cloned repository:  sudo bash deploy/setup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
here="$(cd "$(dirname "$0")/.." && pwd)"
[ "$here" = /opt/slate ] || { echo "Clone the repository to /opt/slate first."; exit 1; }

# Building the web app needs more memory than a 1GB server has.
if ! swapon --show | grep -q .; then
  fallocate -l 3G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Node 24 and Caddy, from their own signed package sources.
apt-get update
apt-get install -y curl gnupg git
install -d /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo 'deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main' > /etc/apt/sources.list.d/nodesource.list
curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/caddy.gpg
echo 'deb [signed-by=/etc/apt/keyrings/caddy.gpg] https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main' > /etc/apt/sources.list.d/caddy.list
apt-get update
apt-get install -y nodejs caddy
corepack enable

id slate >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/slate slate
install -d -o slate -g slate /var/lib/slate/uploads
chown -R slate:slate /opt/slate

if [ ! -f /etc/slate/env ]; then
  install -d -m 750 -g slate /etc/slate
  install -m 640 -g slate deploy/env.example /etc/slate/env
  fill() { sed -i "s|^$1=\$|$1=$2|" /etc/slate/env; }
  fill SLATE_APP_PASSWORD "$(openssl rand -hex 24)"
  fill SLATE_AUTH_PASSWORD "$(openssl rand -hex 24)"
  fill BETTER_AUTH_SECRET "$(openssl rand -hex 32)"
  fill NOTES_KEY "$(openssl rand -base64 32)"
fi

install -m 644 deploy/slate-api.service deploy/slate-web.service /etc/systemd/system/
systemctl daemon-reload
echo
echo "Now edit /etc/slate/env (sudo nano /etc/slate/env), then run: sudo bash deploy/update.sh"
