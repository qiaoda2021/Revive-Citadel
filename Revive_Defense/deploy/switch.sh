#!/bin/bash
# One release, one drop-in. Do not replace any app, unit, database or Nginx file.
set -euo pipefail
umask 077
cd /root/revive-defense-1226-1159
[[ $EUID == 0 && $(hostname -s) == ser9h3qltdj34 ]] || exit 91
[[ $# == 1 && $1 =~ ^(apply|rollback)$ ]] || exit 92
exec 9>switch.lock
flock -n 9 || exit 93
folder=/etc/systemd/system/revive.service.d
drop=$folder/90-revive-defense.conf
source_file=$PWD/gateway1/90-revive-defense.conf
hash=33006d5468939263340e2af58b524fbe854d6ed069fd7af30b711294b14dc433
echo "$hash  $source_file" | sha256sum -c -
sha256sum -c release/expected.sha256
cmp /etc/systemd/system/revive.service before/revive.service
test "$(systemctl show revive -p FragmentPath --value)" = /etc/systemd/system/revive.service
systemctl is-active revive revive-defense nginx citadel-35-renew.timer
test -f /var/lib/revive/store.sqlite
db=$(stat -c '%d:%i' /var/lib/revive/store.sqlite)
pid=$(systemctl show revive -p MainPID --value)
case $1 in
  apply)
    test -z "$(systemctl show revive -p DropInPaths --value)"
    [[ ! -e $drop && ! -L $drop && ! -L $folder && ! -e /run/revive-defense-control ]]
    install -d -m755 "$folder"
    ;;
  rollback)
    test "$(systemctl show revive -p DropInPaths --value)" = "$drop"
    test ! -L "$drop"
    cmp "$source_file" "$drop"
    ;;
esac
probe(){
  local mode=$1
  for i in {1..24}; do
    if systemctl is-active -q revive &&
       /opt/revive/node /opt/revive-defense/verify/probe.mjs 4317 "$mode" 2>/dev/null; then
      return 0
    fi
    sleep .25
  done
  return 1
}
idle(){
  local quiet=0 connections
  for i in {1..60}; do
    connections=$(ss -Hnt state established '( sport = :4317 )') || return 1
    if [[ -z $connections ]]; then quiet=$((quiet+1)); else quiet=0; fi
    if ((quiet>=8)); then return 0; fi
    sleep .25
  done
  echo "Revive still busy; no restart" >&2
  return 1
}
attach(){
  # noclobber, then atomically link into the service directory.
  local staged
  staged=$(mktemp "$folder/.defense.XXXXXXXX") || return 1
  install -m644 "$source_file" "$staged" && ln "$staged" "$drop" || return 1
  unlink "$staged"
}
detach(){
  [[ ! -L $drop ]] && cmp "$source_file" "$drop" && unlink "$drop"
}
dirty=0
restarted=0
finish(){
  local rc=$?
  trap - EXIT
  trap '' INT TERM HUP
  if ((dirty)); then
    echo "Restoring prior startup settings" >&2
    if [[ $1 == apply ]]; then detach; old=original; else attach; old=protected; fi
    systemctl daemon-reload
    if ((restarted)); then systemctl restart revive; fi
    probe "$old"
    echo "Prior startup settings verified"
  fi
  exit "$rc"
}
trap 'finish "$1"' EXIT
trap 'exit 130' INT TERM HUP
if [[ $1 == apply ]]; then attach; mode=protected; else detach; mode=original; fi
dirty=1
systemd-analyze verify /etc/systemd/system/revive.service
systemctl daemon-reload
if [[ $1 == apply ]]; then
  test "$(systemctl show revive -p DropInPaths --value)" = "$drop"
else
  test -z "$(systemctl show revive -p DropInPaths --value)"
fi
idle
sha256sum --status -c release/expected.sha256
test "$pid" = "$(systemctl show revive -p MainPID --value)"
restarted=1
systemctl restart revive
probe "$mode"
test "$db" = "$(stat -c '%d:%i' /var/lib/revive/store.sqlite)"
sha256sum --status -c release/expected.sha256
systemctl is-active revive revive-defense nginx citadel-35-renew.timer
systemctl is-enabled revive revive-defense
dirty=0
date -Is
echo "Defense $1 OK"
