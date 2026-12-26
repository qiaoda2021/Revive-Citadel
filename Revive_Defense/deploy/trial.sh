#!/bin/bash
set -euo pipefail
test "$(id -u)" != 0
test "$RUNTIME_DIRECTORY" = /run/revive-defense-trial
test ! -r /var/lib/revive/store.sqlite
test "$PWD" = /opt/revive/app
umask 077
out="$RUNTIME_DIRECTORY/ready"
/opt/revive/node /opt/revive-defense/online.mjs --trial >"$out" &
pid=$!
trap 'kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
for i in {1..60}; do
  kill -0 "$pid"
  if grep -q '^Revive defense active ' "$out"; then break; fi
  sleep .1
done
port=$(sed -n 's/^Revive defense active \([0-9]*\)$/\1/p' "$out")
[[ "$port" =~ ^[1-9][0-9]+$ ]]
/opt/revive/node /opt/revive-defense/verify/probe.mjs "$port" trial
