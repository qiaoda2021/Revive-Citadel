#!/bin/bash
set -euo pipefail
cd /root/citadel-35/bundle
sha256sum -c SHA256SUMS --quiet
test "$(hostname -s)" = ser9h3qltdj34
name=citadel-35
conf=/etc/nginx/conf.d/citadel-35.conf
def=/etc/nginx/sites-enabled/default
old=/root/citadel-35
root=/var/www/citadel-35
case "$1" in
http)
 test ! -e "$conf"
 test ! -e "$root"
 test ! -e "$old/default.bak"
 if test -e "$def"; then test "$(readlink -f "$def")" = /etc/nginx/sites-available/default;fi
 install -d -m755 "$root" /var/www/citadel-acme/.well-known/acme-challenge
 install -m644 index.html revive.html "$root/"
 if test -L "$def"; then mv "$def" "$old/default.bak";fi
 trap 'mv "$conf" "$old/failed-http" 2>/dev/null || :; if test -L "$old/default.bak"; then mv "$old/default.bak" "$def";fi; nginx -t && systemctl reload nginx' ERR
 install -m644 plain.conf "$conf"
 nginx -t
 systemctl enable --now nginx
 systemctl reload nginx
 sleep 1
 curl -fsS -H "Host: 39.109.58.35" http://127.0.0.1/ | cmp - index.html
 curl -fsS -H "Host: 39.109.58.35" http://127.0.0.1/revive | cmp - revive.html
 trap - ERR
 ;;
https)
 test -s /etc/letsencrypt/live/39.109.58.35/fullchain.pem
 cmp plain.conf "$conf"
 cp -p "$conf" "$old/plain.bak"
 trap 'cp -p "$old/plain.bak" "$conf"; nginx -t && systemctl reload nginx' ERR
 install -m644 https.conf "$conf"
 nginx -t
 systemctl reload nginx
 sleep 1
 curl -fsS --connect-to 39.109.58.35:443:127.0.0.1:443 https://39.109.58.35/ | cmp - index.html
 curl -fsS --connect-to 39.109.58.35:443:127.0.0.1:443 https://39.109.58.35/revive | cmp - revive.html
 trap - ERR
 ;;
renew)
 install -m755 reload-nginx /opt/citadel-35-acme/reload-nginx
 install -m644 citadel-35-renew.service citadel-35-renew.timer /etc/systemd/system/
 systemd-analyze verify /etc/systemd/system/citadel-35-renew.{service,timer}
 systemctl daemon-reload
 systemctl enable --now citadel-35-renew.timer
 systemctl start citadel-35-renew.service
 systemctl list-timers citadel-35-renew.timer --no-pager
 ;;
*) exit 2;;
esac
echo "OK $1"
