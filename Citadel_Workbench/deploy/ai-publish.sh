#!/bin/bash
set -euo pipefail
cd /root/revive-ai-1226
sha256sum --quiet -c Revive_Defense/deploy/expected.sha256
test "$(stat -c %s /etc/revive/ai.master)" = 32
test -s previous/store.sqlite
test ! -e /opt/revive/app/settings.mjs
/opt/revive/node /opt/revive-defense/control.mjs status | grep -q '"profile":"normal".*"active":0'
trap 'bash Citadel_Workbench/deploy/ai-rollback.sh' ERR
install -m644 Citadel_Workbench/live/{app.js,app.css,server.mjs,checks.mjs,settings.mjs} /opt/revive/app/
install -m644 Revive_Defense/defend.mjs /opt/revive-defense/defend.mjs
install -m644 Citadel_Workbench/deploy/revive.service /etc/systemd/system/revive.service
systemd-analyze verify /etc/systemd/system/revive.service
systemctl daemon-reload
systemctl restart revive
sleep 2
systemctl is-active revive revive-defense nginx
site(){ curl --max-time 10 -sS --noproxy '*' --resolve 39.109.58.35:443:127.0.0.1 "https://39.109.58.35$@"; }
site /revive/app.js -f | cmp - Citadel_Workbench/live/app.js
site /revive/app.css -f | cmp - Citadel_Workbench/live/app.css
site /api/revive/session -f | grep -q '"online":true'
site /api/revive/shop -f | grep -q '"products"'
test "$(site /api/revive/ai-settings -o /dev/null -w '%{http_code}')" = 401
test "$(site /api/revive/ai-settings -H 'Origin: https://39.109.58.35' -H 'Content-Type: application/json' -d '{}' -o /dev/null -w '%{http_code}')" = 401
/opt/revive/node /opt/revive-defense/control.mjs status | grep -q '"profile":"normal"'
test -s /run/credentials/revive.service/revive-ai
trap - ERR
echo AI_PUBLISHED
