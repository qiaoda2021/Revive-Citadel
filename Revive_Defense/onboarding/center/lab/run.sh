#!/usr/bin/env bash
# Destructive integration lab for a fresh, disposable GitHub-hosted VM only.
# Never run on a merchant machine. The workflow destroys this VM after the job.
set +x
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C SYSTEMD_PAGER=cat
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_USE_ENV_PROXY TAR_OPTIONS
readonly workspace=/home/runner/work/Revive-Citadel/Revive-Citadel
readonly lab="$workspace/Revive_Defense/onboarding/center/lab"
readonly temp=/home/runner/work/_temp
readonly id=rv-abcdef012345 host=shop.revive.example.edu
readonly private=/root/revive-ci node=/opt/revive/node
readonly first_kit="$private/kit" next_kit="$private/kit-1"
readonly shop="/opt/revive-shops/$id" site="/opt/revive-sites/$id"
kit=$first_kit
readonly store="revive-$id-store.service" agent="revive-$id-agent.service"
readonly main=/etc/nginx/nginx.conf route="/etc/nginx/revive-sites/$id.conf"

# Only fixed stage names may be sent to Actions. Keep CLI diagnostics, headers,
# database contents, certificates, receipts and the service journal private.
exec 3>&1 >/dev/null 2>&1
stage() {
  step=$1
  printf 'Revive lab · %s\n' "$step" >&3
}
absent() {
  if [[ -e $1 || -L $1 ]]; then
    if (( checked )); then
      printf 'Unexpected retained path %s\n' "$1" >&3
      stat -c '%F %u:%g %a' -- "$1" >&3
    fi
    return 1
  fi
}
unit_value() {
  systemctl show --property="$2" --value "$1"
}
unregistered() {
  local state
  state=$(unit_value "$1" LoadState) || [[ $? == 4 ]]
  [[ $state == not-found ]]
  absent "/etc/systemd/system/$1"
  absent "/etc/systemd/system/multi-user.target.wants/$1"
}
owned_unit() {
  local file="/etc/systemd/system/$1"
  [[ -f $file && ! -L $file && $(unit_value "$1" FragmentPath) == "$file" &&
     -z $(unit_value "$1" DropInPaths) ]] && cmp -s "$site/units/$1" "$file"
}
checked=0
mounted=0
opt_restore=
nginx_started=0
deploying=0
failed_line=
cleanup() {
  local status=$1 line=$2 unit
  trap - EXIT ERR
  set +e
  if (( status && checked )); then
    # Whitelist status fields before stopping anything. Never dump status,
    # journal entries, process arguments or environment variables.
    for path in "/run/revive-$id-origin" "/run/revive-$id-entry" "/run/$id-control"; do
      if [[ -d $path ]]; then
        printf 'Remaining runtime directory %s\n' "$path" >&3
        stat -c '%F %u:%g %a' "$path"/{http,policy}.sock >&3
      fi
    done
    for unit in nginx.service "$store" "$agent"; do
      printf '%s\n' "$unit" >&3
      systemctl show --property=LoadState,ActiveState,SubState,Result,NRestarts,ExecMainCode,ExecMainStatus "$unit" |
        grep -E '^(LoadState|ActiveState|SubState|Result|NRestarts|ExecMainCode|ExecMainStatus)=[a-z0-9-]+$' >&3
    done
  fi
  if (( nginx_started )); then
    systemctl stop nginx.service || status=1
  fi
  if (( deploying )); then
    # A failed deployment might have registered only one of the two units.
    for unit in "$agent" "$store"; do
      if owned_unit "$unit"; then
        systemctl stop "$unit" || status=1
      fi
    done
  fi
  if (( mounted )); then
    [[ $main -ef $private/nginx.conf ]] && umount "$main" || status=1
  fi
  if [[ -n $opt_restore ]]; then
    read -r uid gid mode <<<"$opt_restore"
    chown "$uid:$gid" /opt && chmod "$mode" /opt || status=1
  fi
  if (( status )); then
    printf 'Revive lab failed during %s (run.sh line %s)\n' "$step" "${failed_line:-$line}" >&3
  else
    printf 'Revive lab passed and test services stopped.\n' >&3
  fi
  exit "$status"
}
trap 'failed_line=${failed_line:-$LINENO}' ERR
trap 'cleanup "$?" "$LINENO"' EXIT
trap 'exit 1' HUP INT TERM

stage 'disposable runner checks'
[[ $# == 2 && $EUID == 0 && ${SUDO_USER:-} == runner &&
   ${REVIVE_EPHEMERAL_CI:-} == revive-ubuntu-24.04 &&
   ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux &&
   ${GITHUB_WORKSPACE:-} == "$workspace" && ${RUNNER_TEMP:-} == "$temp" ]]
[[ $(realpath -e /home/runner/work) == /home/runner/work &&
   $(realpath -e "$workspace") == "$workspace" && $(pwd -P) == "$workspace" &&
   $(realpath -e "$0") == "$lab/run.sh" && -d $workspace/.git &&
   $1 == "$temp/revive-lab-kit" && $(realpath -e "$1") == "$1" &&
   $2 == /* && -f $2 && -x $2 && ! -L $2 ]]
grep -qx 'ID=ubuntu' /usr/lib/os-release
grep -qx 'VERSION_ID="24.04"' /usr/lib/os-release
[[ $(cat /proc/1/comm) == systemd && $("$2" --version) == v24.* ]]
runner_uid=$(id -u runner)
[[ $(stat -c '%u:%a' "$1") == "$runner_uid:700" ]]
for file in "$1/kit.tgz" "$1/approval.json" "$1/approval-1.json"; do
  [[ -f $file && ! -L $file && $(stat -c '%u:%a:%h' "$file") == "$runner_uid:600:1" ]]
done

stage 'unused service names and isolated loopback listener'
for path in /opt/revive* /etc/revive* /root/revive* /run/revive* /run/rv-*-control \
    /var/lib/revive* /etc/nginx/revive* /etc/systemd/system/revive*; do
  absent "$path"
done
if grep -Eq '^(revive|rv-[a-f0-9]{12}-)' /etc/passwd /etc/group; then exit 1; fi
# A filtered query can exit non-zero when the requested units do not exist.
# Check the successful full listing instead, keeping pipefail for real errors.
registered=$(systemctl list-unit-files --no-legend --no-pager | awk '$1 ~ /^revive/ {print $1}')
loaded=$(systemctl list-units --all --plain --no-legend --no-pager | awk '$1 ~ /^revive/ {print $1}')
listeners=$(ss -H -ltn 'sport = :443')
[[ -z $registered && -z $loaded && -z $listeners ]]
unregistered "$store"
unregistered "$agent"
[[ $(unit_value nginx.service ActiveState) == inactive &&
   $(unit_value nginx.service LoadState) == loaded &&
   $(realpath -e "$main") == "$main" && -f $main && $(stat -c %u "$main") == 0 ]]
absent /run/nginx.pid
if pgrep -x nginx || mountpoint -q "$main"; then exit 1; fi
checked=1

stage 'private kit and disposable TLS identity'
mkdir -m 0700 "$private" "$private/kit" /etc/revive-shops "/etc/revive-shops/$id" /etc/nginx/revive-sites
# Hosted tool caches may live under a group-writable /opt. Match the real
# installer contract on this VM only, without changing any child permissions.
[[ -d /opt && ! -L /opt ]]
opt_restore=$(stat -c '%u %g %a' /opt)
printf 'Runner /opt before fixture: %s\n' "$opt_restore" >&3
chown 0:0 /opt
chmod 0755 /opt
mkdir -m 0755 /opt/revive /opt/revive-shops "$shop"
install -m 0755 "$2" "$node"
stat -c '%n %u %g %a' /opt /opt/revive "$node" >&3
"$node" --version >&3
install -m 0600 "$1/kit.tgz" "$private/kit.tgz"
python3 -IB - "$private/kit.tgz" "$kit" <<'PY'
import sys, tarfile
with tarfile.open(sys.argv[1], 'r:gz') as archive:
    entries = archive.getmembers()
    if not all(item.isfile() and not item.name.startswith('/') and '..' not in item.name.split('/') for item in entries):
        sys.exit(1)
    archive.extractall(sys.argv[2], filter='data')
PY
absent "$kit/approval.json"
# Keep a clean copy of the same binding. Neither copy can inherit the other
# copy's approval, CLI reports or receipt suffixes.
absent "$next_kit"
cp -aT -- "$kit" "$next_kit"
install -m 0600 "$1/approval.json" "$kit/approval.json"
install -m 0600 "$1/approval-1.json" "$private/approval-1.json"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$host" \
  -addext "subjectAltName=DNS:$host" -keyout "$private/tls.key" -out "$private/tls.crt"
(
  cd "$kit"
  "$node" --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
import {validateBinding} from './proof.mjs';
import {maintenance} from './linux/ingress.mjs';
const site = validateBinding(JSON.parse(readFileSync('binding.json', 'utf8')));
if (site.id !== 'rv-abcdef012345' || site.origin !== 'https://shop.revive.example.edu') process.exit(1);
writeFileSync('/root/revive-ci/maintenance.conf', maintenance(site), {flag:'wx',mode:0o600});
JS
)
install -m 0600 "$private/maintenance.conf" "$route"
cat >"$private/nginx.conf" <<EOF
user www-data;
worker_processes 1;
pid /run/nginx.pid;
error_log /dev/null crit;
events { worker_connections 128; }
http {
    access_log off;
    server {
        listen 127.0.0.1:443 ssl;
        server_name $host;
        ssl_certificate $private/tls.crt;
        ssl_certificate_key $private/tls.key;
        location = / { default_type text/plain; return 200 "revive-ci-root"; }
        include $route;
        location / { return 404; }
    }
}
EOF
# Keep the package's default server and main configuration intact. The CLI
# uses the real nginx.service, so both nginx -t and reload see this same file.
mount --bind "$private/nginx.conf" "$main"
mounted=1
nginx -t
nginx_started=1
systemctl start nginx.service
[[ $(ss -H -ltn 'sport = :443' | awk '{print $4}') == 127.0.0.1:443 ]]

client() {
  printf 'Revive lab · client %s\n' "$1" >&3
  "$node" "$lab/client.mjs" "$1" 3>&-
}
connect() (
  cd "$kit" || exit 2
  printf 'Revive lab · CLI %s\n' "$1" >&3
  NODE_EXTRA_CA_CERTS="$private/tls.crt" "$node" connect.mjs "$@" 3>&-
)
report() (
  # Exercise piped stdout, keeping the full frame in a new root-only file.
  # pipefail propagates a CLI failure even if the reader reached EOF cleanly.
  set -C
  local kind=$1
  shift
  connect "$@" --report | cat >"$kit/$kind.frame"
)
running() {
  local unit
  for unit in "$store" "$agent"; do
    owned_unit "$unit"
    systemctl is-active --quiet "$unit"
    systemctl is-enabled --quiet "$unit"
    [[ $(unit_value "$unit" MainPID) =~ ^[1-9][0-9]*$ ]]
  done
}

stage 'local fixture and two private databases'
for role in store agent; do
  account="$id-$role"
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$account"
  install -d -m 0700 -o "$account" -g "$account" "/var/lib/revive-$account"
done
openssl rand -out "/etc/revive-shops/$id/revive-ai" 32
for name in server.mjs settings.mjs auth.mjs checks.mjs guard.mjs shop.mjs index.html app.js app.css; do
  install -m 0644 "$workspace/Citadel_Workbench/live/$name" "$shop/$name"
done
client seed
client paused

stage 'read-only checks'
report ready doctor
connect inspect
absent "$site"
unregistered "$agent"
unregistered "$store"
cmp -s "$route" "$private/maintenance.conf"

stage 'untrusted TLS must fail before either writer starts'
deploying=1
sha256sum "/var/lib/revive-$id-store/store.sqlite" "/var/lib/revive-$id-agent/defense.sqlite" >"$private/before.sha256"
# Deliberately omit the disposable CA, then retry normally with the same approval.
if "$node" "$kit/connect.mjs" deploy "--confirm-$id" 3>&-; then exit 1; fi
[[ -s "$site/credentials/approval-state" ]]
unregistered "$store"
unregistered "$agent"
absent "$kit/active.json"
cmp -s "$route" "$private/maintenance.conf"
sha256sum --check --status "$private/before.sha256"
client paused

stage 'approved deployment and receipt'
report active deploy "--confirm-$id"
running
"$node" "$lab/check.mjs" "$kit" 3>&-
store_pid=$(unit_value "$store" MainPID)
agent_pid=$(unit_value "$agent" MainPID)
sha256sum "$site"/credentials/{site,front,link,proxy.conf} "/etc/revive-shops/$id/revive-ai" >"$private/retained.sha256"

stage 'repeat deployment without service or credential replacement'
connect deploy "--confirm-$id"
running
[[ -s $kit/active-1.json ]]
[[ $(unit_value "$store" MainPID) == "$store_pid" && $(unit_value "$agent" MainPID) == "$agent_pid" ]]
sha256sum --check --status "$private/retained.sha256"

stage 'ordinary shop activity'
client exercise

stage 'automatic recovery of only the disposable agent'
running
restarts=$(unit_value "$agent" NRestarts)
[[ $restarts =~ ^[0-9]+$ ]]
systemctl kill --signal=SIGKILL "$agent"
for ((attempt=0; attempt<100; attempt++)); do
  if [[ $(unit_value "$agent" NRestarts) -gt $restarts &&
        $(unit_value "$agent" ActiveState) == active &&
        $(unit_value "$agent" MainPID) =~ ^[1-9][0-9]*$ ]]; then break; fi
  sleep 0.2
done
running
[[ $(unit_value "$agent" NRestarts) -gt $restarts && $(unit_value "$agent" MainPID) != "$agent_pid" &&
   $(unit_value "$store" MainPID) == "$store_pid" ]]
connect inspect
client recover

stage 'ordered restart and session continuity'
agent_pid=$(unit_value "$agent" MainPID)
systemctl restart "$store" "$agent"
running
[[ $(unit_value "$store" MainPID) != "$store_pid" && $(unit_value "$agent" MainPID) != "$agent_pid" ]]
connect inspect
client recover

withdrawn() {
  unregistered "$agent"
  unregistered "$store"
  absent "/run/revive-$id-origin"
  absent "/run/revive-$id-entry"
  absent "/run/$id-control"
  if [[ $kit == "$first_kit" ]]; then
    absent "$kit/active-2.json"
  else
    absent "$kit/active-1.json"
  fi
  [[ -s $kit/withdrawn.json ]]
  "$node" "$lab/check.mjs" "$kit" 3>&-
  nginx -t
  cmp -s "$route" "$private/maintenance.conf"
  [[ $(stat -c '%u:%g:%a' "$route") == 0:0:600 ]]
  sha256sum --check --status "$private/retained.sha256"
  client paused
  client final
}
reject_replay() {
  local phase=$1
  shift
  local output="$kit/replay-$phase-$1.out" error="$kit/replay-$phase-$1.err"
  absent "$output"
  absent "$error"
  if connect "$@" >"$output" 2>"$error"; then
    exit 1
  else
    [[ $? == 3 ]]
  fi
  [[ ! -s $output ]]
  grep -Fq '批准轮次已失效' "$error"
  withdrawn
}

save_evidence() {
  absent "$kit/evidence.sha256"
  sha256sum "$kit"/{binding,approval,ready,active,withdrawn}.json \
    "$kit"/{ready,active,withdrawn}.frame >"$kit/evidence.sha256"
}

stage 'withdrawal, maintenance route and retained data'
report withdrawn withdraw "--confirm-$id"
stage 'verify withdrawn units, private receipts and offline data'
withdrawn
save_evidence
sha256sum "$kit/active-1.json" >>"$kit/evidence.sha256"

# Retain the cleanup guard until both refusal checks have verified that no
# service was started. Use the original still-signed, unexpired approval.
stage 'withdrawn approval cannot deploy'
cmp -s "$1/approval.json" "$kit/approval.json"
reject_replay first deploy "--confirm-$id" --report
stage 'withdrawn approval cannot activate'
cmp -s "$1/approval.json" "$kit/approval.json"
reject_replay first activate

stage 'new approval for the same installed site'
sha256sum --check --status "$first_kit/evidence.sha256"
kit=$next_kit
install -m 0600 "$private/approval-1.json" "$kit/approval.json"
report ready doctor
report active deploy "--confirm-$id"
running
"$node" "$lab/check.mjs" "$kit" 3>&-
sha256sum --check --status "$private/retained.sha256"
stage 'original sessions and shop data after reactivation'
client recover

stage 'withdraw the second generation and verify both sets of receipts'
report withdrawn withdraw "--confirm-$id"
withdrawn
save_evidence
for kit in "$first_kit" "$next_kit"; do
  if [[ $kit == "$first_kit" ]]; then
    stage 'first approval remains revoked after reactivation and withdrawal'
  else
    stage 'second approval revoked after its own withdrawal'
  fi
  sha256sum --check --status "$kit/evidence.sha256"
  reject_replay second deploy "--confirm-$id" --report
  reject_replay second activate
done
sha256sum --check --status "$first_kit/evidence.sha256" "$next_kit/evidence.sha256"
deploying=0
