#!/bin/bash
set -euo pipefail
cd /root/revive-live-1226
sha256sum -c static.sha256
systemctl is-active revive
conf=/etc/nginx/conf.d/citadel-35.conf
trap 'bash deploy/rollback.sh' ERR
install -m644 deploy/https.conf "$conf.new"
mv -f "$conf.new" "$conf"
nginx -t
systemctl reload nginx
sleep 2
curlsite(){ curl --noproxy '*' --max-time 8 -sS --resolve 39.109.58.35:443:127.0.0.1 "https://39.109.58.35$@"; }
curlsite / -f | cmp - backup/index.html
for path in /revive /revive/ /revive.html; do
  curlsite "$path" -f | cmp - live/index.html
done
for file in app.js app.css; do
  curlsite "/revive/$file" -f | cmp - "live/$file"
done
curlsite /api/revive/session -f | grep -F '"online":true'
curlsite /api/revive/shop -f | grep -q '"products"'
test "$(curlsite /api/revive/state -o /dev/null -w '%{http_code}')" = 401
test "$(curlsite /revive -X POST -o /dev/null -w '%{http_code}')" = 405
for path in /user /admin /admin/ /admin/products /admin/orders /admin/customers; do
  test "$(curlsite "$path" -o /dev/null -w '%{http_code} %{redirect_url}')" = "302 https://revive-dualguard-v11.plaidhazel4096.chatgpt.site$path"
done
systemctl enable revive
trap - ERR
echo PUBLISH_OK
