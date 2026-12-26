#!/bin/bash
set -euo pipefail
cd /root/revive-live-1226
conf=/etc/nginx/conf.d/citadel-35.conf
cmp -s "$conf" deploy/https.conf || cmp -s "$conf" backup/citadel-35.conf || { echo "Config changed, check manually"; exit 1; }
echo "6d6822103f57839ac1ec0592dedca9f5f435ab8a5fa15513c7534c44d73cd37a  backup/citadel-35.conf" | sha256sum -c -
install -m644 backup/citadel-35.conf "$conf.rollback"
mv -f "$conf.rollback" "$conf"
nginx -t
systemctl reload nginx
sleep 1
sha256sum -c static.sha256
curl -fsS --noproxy '*' --resolve 39.109.58.35:443:127.0.0.1 https://39.109.58.35/revive | cmp - backup/revive.html
systemctl disable --now revive
echo ROLLBACK_OK
