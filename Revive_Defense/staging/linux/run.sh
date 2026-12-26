#!/usr/bin/env bash
# Run from a private, verified staging tree. No production content or persistent unit.
set -Eeuo pipefail
umask 077
export LC_ALL=C
[[ $EUID == 0 && $# == 0 ]]
src=$(realpath "$(dirname "$0")/../../..")
[[ "$src" =~ ^/run/revive-check\.[a-zA-Z0-9]{8}/src$ ]]
[[ $(stat -c '%u:%a' "$src/..") == 0:700 && $(stat -c '%u:%a' "$src") == 0:755 ]]
node=/opt/revive/node
[[ $("$node" -v) == v24.* ]]
for tool in systemd-run systemctl setpriv flock nginx openssl; do command -v "$tool" >/dev/null; done
stage=staging/linux
id=rvt$(openssl rand -hex 5)
secrets="$(dirname "$src")/credentials"
mkdir -m 700 "$secrets"
declare -a services=()
cleanup() {
  local rc=$?
  trap - EXIT
  set +e
  for unit in "$@"; do
    # Also stop a unit currently waiting for RestartSec, before releasing its UID.
    if [[ $(systemctl show -p LoadState --value "$unit") != not-found ]]; then
      systemctl stop "$unit" || rc=1
    fi
  done
  for role in agent store client front control; do
    if [[ -e /run/$id-$role ]]; then echo "Runtime cleanup incomplete: $id-$role" >&2; rc=1; fi
  done
  exit "$rc"
}
trap 'cleanup "${services[@]}"' EXIT
trap 'echo "Linux drill stopped at line $LINENO" >&2' ERR
trap 'exit 1' HUP INT TERM
base=(--quiet --collect -p Type=exec -p NoNewPrivileges=yes -p UMask=0077 -p PrivateTmp=yes
  -p PrivateDevices=yes -p ProtectSystem=strict -p ProtectHome=yes -p ProtectProc=invisible
  -p ProtectControlGroups=yes -p ProtectKernelTunables=yes -p CapabilityBoundingSet=
  -p "RestrictAddressFamilies=AF_INET AF_UNIX AF_NETLINK" -p RestrictSUIDSGID=yes
  -p "InaccessiblePaths=-/var/lib/revive -/var/lib/private/revive -/etc/revive -/opt/revive/app -/opt/revive-defense -/var/www -/run/revive-defense-control"
  -p "BindReadOnlyPaths=$src:/srv/revive-stage" -p WorkingDirectory=/srv/revive-stage/Revive_Defense
  -p CPUQuota=50% -p CPUWeight=10 -p Nice=10
  -p TimeoutStopSec=10)
launch() {
  local unit="$id-$1.service"
  shift
  systemd-run "${base[@]}" --unit="$unit" "$@"
  services=("$unit" "${services[@]}")
}
isolated=(-p PrivateNetwork=yes -p DynamicUser=yes -p RuntimeMaxSec=180 -p TasksMax=96 -p MemoryMax=384M --pipe --wait)
systemd-run "${base[@]}" "${isolated[@]}" "$node" staging/run.mjs rehearse --candidate
systemd-run "${base[@]}" "${isolated[@]}" \
  -p 'TemporaryFileSystem=/mnt:rw,size=2M,mode=1777,nosuid,nodev,noexec' "$node" "$stage/storage.mjs"
base+=(-p TasksMax=32 -p MemoryMax=224M)
# Keep the original assets intact. Publish only the three selected files in this test namespace.
web="$src/console-web"
mkdir -m 755 "$web"
sed 's|"/revive/app\.|"/revive/security/app.|g' "$src/Revive_Defense/console/index.html" >"$web/index.html"
chmod 644 "$web/index.html"
install -m 644 "$src/Revive_Defense/console/app.js" "$src/Revive_Defense/console/app.css" "$web/"
pid() {
  local p
  p=$(systemctl show -p MainPID --value "$id-$1.service")
  [[ "$p" =~ ^[1-9][0-9]+$ ]] || return 1
  echo "$p"
}
client=/run/$id-client
control=/run/$id-control
store=/run/$id-store
agent=/run/$id-agent
front=/run/$id-front
# These unprivileged reservations hold UIDs and directories across stop/start boundaries.
declare -A uid
for role in client store agent; do
  [[ ! -e /run/$id-$role ]]
  launch "$role" -p PrivateNetwork=yes -p DynamicUser=yes -p "RuntimeDirectory=$id-$role" \
    -p RuntimeDirectoryMode=0700 -p RuntimeMaxSec=210 /usr/bin/sleep 200
  user=$(stat -c %u "/run/$id-$role")
  [[ "$user" -ge 61184 && "$user" -le 65519 && $(stat -c '%g:%a' "/run/$id-$role") == "$user:700" ]]
  uid[$role]=$user
done
net=/proc/$(pid client)/ns/net
[[ $(readlink "$net") != "$(readlink /proc/self/ns/net)" ]]
base+=(-p "NetworkNamespacePath=$net" -p RuntimeMaxSec=140)
as_role() {
  local user=${uid[$1]}
  userArgs=(-p "User=$user" -p "Group=$user" -p "ReadWritePaths=/run/$id-$1")
}
private() {
  [[ ! -L "$1" && $(stat -c '%u:%a:%h' "$1") == "${uid[$2]}:${3:-600}:1" ]]
}
deny() {
  local user=${uid[$1]}
  shift
  setpriv --reuid="$user" --regid="$user" --clear-groups --no-new-privs /bin/sh -ec '
    for path in "$@"; do test ! -r "$path" && test ! -w "$path" || exit 1; done' sh "$@"
}
for name in link front setup; do openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n' >"$secrets/$name"; done
openssl rand 32 >"$secrets/master"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 \
  -subj /CN=192.0.2.20 -addext subjectAltName=IP:192.0.2.20 \
  -keyout "$secrets/key" -out "$secrets/cert" 2>/dev/null
cred=/run/credentials/$id-front.service
# Do not put secrets in command lines, unit metadata or logs.
while IFS= read -r line || [[ -n "$line" ]]; do
  line=${line//@DIR@/$front}
  line=${line//@CRED@/$cred}
  printf '%s\n' "${line//@FRONT@/$(<"$secrets/front")}"
done <"$src/Revive_Defense/$stage/front.conf" >"$secrets/config"
launch front -p DynamicUser=yes -p "RuntimeDirectory=$id-front" -p RuntimeDirectoryMode=0700 \
  -p "LoadCredential=config:$secrets/config" \
  -p "LoadCredential=cert:$secrets/cert" -p "LoadCredential=key:$secrets/key" \
  /usr/sbin/nginx -e stderr -p "$front/" -c "$cred/config"
uid[front]=$(stat -c %u "$front")
[[ $(printf '%s\n' "${uid[@]}" | sort -u | wc -l) == 4 && ${uid[front]} -gt 0 ]]
check_net() {
  [[ $(readlink /proc/"$(pid "$1")"/ns/net) == "$(readlink "$net")" ]]
}
check_net front
[[ $(systemctl show "$id-front.service" -p MemoryMax --value) == 234881024 ]]
[[ $(systemctl show "$id-front.service" -p TasksMax --value) == 32 ]]
probe() {
  local credentials=()
  if [[ $1 == before ]]; then credentials=(-p "LoadCredential=setup:$secrets/setup"); fi
  as_role client
  # This host does not enforce SocketBindDeny. Explicitly disallow bind(2)
  # for the independent client and test it while the store port is vacant.
  systemd-run "${base[@]}" "${userArgs[@]}" --wait --pipe -p "LoadCredential=cert:$secrets/cert" \
    -p 'SystemCallFilter=~bind' -p SystemCallErrorNumber=EPERM \
    "${credentials[@]}" "$node" "$stage/probe.mjs" "$1" "$client" "$(readlink "$net")"
}
# A lock on the service's private directory covers startup, SQLite open and final close.
start() {
  local mode=$1 role=store dir="$store" flags=() p
  case "$mode" in
    agent) role=agent; dir="$agent"; flags=(-p "LoadCredential=front:$secrets/front" -p "LoadCredential=link:$secrets/link");;
    store) flags=(-p "LoadCredential=link:$secrets/link" -p "LoadCredential=revive-ai:$secrets/master");;
    combined) flags=(-p "LoadCredential=front:$secrets/front" -p "LoadCredential=revive-ai:$secrets/master")
      if [[ ! -e "$store/store.sqlite" ]]; then flags+=(-p "LoadCredential=setup:$secrets/setup"); fi;;
    *) return 1;;
  esac
  as_role "$role"
  if [[ $mode != store ]]; then
    flags+=(-p "RuntimeDirectory=$id-control" -p RuntimeDirectoryMode=0700)
  fi
  if [[ $mode == agent ]]; then flags+=(-p Restart=on-failure -p RestartSec=1); fi
  launch "run-$mode" "${userArgs[@]}" "${flags[@]}" \
    /usr/bin/flock --no-fork -n -E 73 "$dir" "$node" "$stage/service.mjs" "$mode" "$dir" "${2:-none}"
  p=$(pid "run-$mode")
  for n in {1..100}; do
    if [[ -f "$dir/ready" && $(<"$dir/ready") == "$p" ]]; then break; fi
    [[ -d /proc/$p ]] || break
    sleep .05
  done
  [[ -f "$dir/ready" && $(<"$dir/ready") == "$p" ]]
  check_net "run-$mode"
  [[ $(systemctl show "$id-run-$mode.service" -p MemoryMax --value) == 234881024 ]]
  [[ $(systemctl show "$id-run-$mode.service" -p TasksMax --value) == 32 ]]
  local status=0
  setpriv --reuid="${uid[$role]}" --regid="${uid[$role]}" --clear-groups \
    /usr/bin/flock -n -E 73 "$dir" /usr/bin/true || status=$?
  [[ $status == 73 ]]
  if [[ $mode != store ]]; then
    [[ -S "$control/policy.sock" ]]
    private "$control/policy.sock" "$role" 700
  fi
}
stop() {
  local p dir="$store"
  [[ "$1" != agent ]] || dir="$agent"
  p=$(pid "run-$1")
  systemctl stop "$id-run-$1.service"
  [[ ! -e /proc/$p && -f "$dir/stopped" && $(<"$dir/stopped") == "$p" ]]
  [[ "$1" == store || ! -e "$control" ]]
  flock -n "$dir" /usr/bin/true
}
handoff() {
  local from=/run/$id-$1/defense.sqlite to=/run/$id-$2/defense.sqlite digest
  # The only transferable file is the synthetic event database, after a clean close.
  for file in "$from" "$to" "$store/store.sqlite"; do
    [[ ! -e "$file-wal" && ! -e "$file-shm" && ! -e "$file-journal" ]]
  done
  [[ ! -e "$to" && ! -L "$to" && -f "$from" ]]
  private "$from" "$1"
  digest=$(sha256sum "$from" | cut -d ' ' -f1)
  mv -nT -- "$from" "$to"
  [[ ! -e "$from" ]]
  chown -h "${uid[$2]}:${uid[$2]}" "$to"
  private "$to" "$2"
  [[ $(sha256sum "$to" | cut -d ' ' -f1) == "$digest" ]]
}
start combined
private "$store/setup.key" store
deny agent "$store/setup.key" "$store/store.sqlite"
probe before
[[ ! -e "$store/setup.key" ]]
stop combined
handoff store agent
start store disconnect
start agent
for suffix in '' -wal -shm; do
  private "$store/store.sqlite$suffix" store
  private "$agent/defense.sqlite$suffix" agent
done
for other in client front agent; do deny "$other" "$store" "$store/store.sqlite" "$secrets/master"; done
for other in client front store; do deny "$other" "$agent" "$agent/defense.sqlite" "$control/policy.sock"; done
echo 'OK distinct UIDs, private SQLite/WAL/SHM and socket, duplicate lock denied'
probe split
[[ $(<"$store/deliveries") == DC ]]
stop store
probe down
echo 'OK isolated client could not bind the vacant store port'
start store timeout
probe timeout
stop store
start store mismatch
probe mismatch
stop store
start store
previous=$(pid run-agent)
stop agent
probe agent-down
start agent
[[ $(pid run-agent) != "$previous" ]]
probe restart
previous=$(pid run-agent)
shop_pid=$(pid run-store)
[[ $(<"$agent/ready") == "$previous" && "$id" =~ ^rvt[0-9a-f]{10}$ ]]
systemctl kill --kill-whom=main --signal=KILL "$id-run-agent.service"
for n in {1..120}; do
  if [[ $(<"$agent/ready") != "$previous" && -S "$control/policy.sock" ]]; then break; fi
  sleep .05
done
[[ $(pid run-store) == "$shop_pid" && $(pid run-agent) != "$previous" && $(pid run-agent) == $(<"$agent/ready") ]]
[[ $(systemctl show "$id-run-agent.service" -p NRestarts --value) == 1 ]]
private "$control/policy.sock" agent 700
check_net run-agent
probe restart
echo 'OK automatic restart after abrupt agent exit, committed state preserved'
stop agent
stop store
handoff agent store
start combined
probe rollback
stop combined
echo 'OK no overlap, clean SQLite transfer both ways, one delivery, one committed order'
