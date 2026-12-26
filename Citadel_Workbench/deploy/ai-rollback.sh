#!/bin/bash
set -euo pipefail
cd /root/revive-ai-1226
test -f previous/app/server.mjs
test -f previous/revive.service
test -f previous/defend.mjs
for f in app.js app.css server.mjs checks.mjs; do
  install -m644 "previous/app/$f" "/opt/revive/app/$f"
done
if [ -f /opt/revive/app/settings.mjs ]; then
  cmp Citadel_Workbench/live/settings.mjs /opt/revive/app/settings.mjs && rm -f /opt/revive/app/settings.mjs
fi
install -m644 previous/defend.mjs /opt/revive-defense/defend.mjs
install -m644 previous/revive.service /etc/systemd/system/revive.service
systemctl daemon-reload
systemctl restart revive
sleep 1
systemctl is-active revive
sha256sum --quiet -c Revive_Defense/deploy/expected.sha256
echo RESTORED
