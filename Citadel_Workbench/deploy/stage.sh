#!/bin/bash
set -euo pipefail
cd /root/revive-live-1226
test "$(hostname -s)" = ser9h3qltdj34
test "$(id -u)" = 0
test "$(./node -v)" = v24.22.1
nginx -t
test ! -e /etc/systemd/system/revive.service
test ! -e /opt/revive
test ! -e /var/lib/revive
test -z "$(ss -H -lnt 'sport = :4317')"
mkdir -m700 backup
cp -p /etc/nginx/conf.d/citadel-35.conf /var/www/citadel-35/{revive,index}.html backup/
cat >static.sha256 <<'END'
6d6822103f57839ac1ec0592dedca9f5f435ab8a5fa15513c7534c44d73cd37a  /etc/nginx/conf.d/citadel-35.conf
a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70  /var/www/citadel-35/index.html
f1f7d08f110203cdf361612487a80680ae3d02c7a8f8d0a8e0db41f55db96b69  /var/www/citadel-35/revive.html
END
sha256sum -c static.sha256
install -d -m755 /opt/revive /opt/revive/app
install -m755 node /opt/revive/node
install -m644 live/{index.html,app.css,app.js,auth.mjs,server.mjs,shop.mjs,checks.mjs,guard.mjs,settings.mjs} /opt/revive/app/
testdir=$(mktemp -d)
trap 'rm -f "$testdir"/*; rmdir "$testdir"' EXIT
install -m644 live/*.mjs live/{index.html,app.js,app.css} "$testdir/"
chmod 755 "$testdir"
(cd "$testdir"; runuser -u nobody -- /opt/revive/node --test *.test.mjs)
install -d -m700 /etc/revive
if [ ! -e /etc/revive/ai.master ]; then (umask 077; openssl rand -out /etc/revive/ai.master 32); fi
install -m644 deploy/revive.service /etc/systemd/system/revive.service
systemd-analyze verify /etc/systemd/system/revive.service
systemctl daemon-reload
systemctl start revive
sleep 2
systemctl is-active revive
test "$(stat -c %a /var/lib/revive/setup.key)" = 600
test "$(stat -c %a /var/lib/revive/store.sqlite)" = 600
test "$(stat -c %u /var/lib/revive/store.sqlite)" != 0
curl -fsS -H 'Host: 39.109.58.35' -H 'X-Forwarded-Proto: https' -H 'X-Real-IP: 127.0.0.1' http://127.0.0.1:4317/api/revive/session | grep -F '"online":true'
echo STAGE_OK
