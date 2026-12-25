#!/bin/bash
set -euo pipefail
export LC_ALL=C
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
fail() { echo "ERROR: $*" >&2; exit 1; }
[[ $# == 1 && ${1:-} =~ ^(apply|rollback)$ ]] || fail 'usage: bash switch.sh apply|rollback'
[[ $EUID == 0 && $(hostname -s) == ser9h3qltdj34 ]] || fail 'wrong user or host'

ip=39.109.58.35
root=/var/www/citadel-35
page=$root/revive.html
conf=/etc/nginx/conf.d/citadel-35.conf
index_sha=a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70
old_page=4dd7ac6460c852af72cdfaf8a9e44c7831a760b45ca435acae6e6b993e604b60
old_conf=5382abcdbab8d0f6dfef699ee6477a154e0e88f53e334ccdeaeb341b51828d74
exec 9< "${conf%/*}"
flock -n 9 || fail 'another deployment is running'
sha256sum switch.sh revive.html https.conf | sort | cmp - <(sort SHA256SUMS) || fail 'package checksum mismatch'
sha() { sha256sum "$1" | cut -d' ' -f1; }
check() { [[ -f $1 && ! -L $1 && $(sha "$1") == "$2" ]] || fail "unexpected file: $1"; }
check "$root/index.html" "$index_sha"
if [[ $1 == apply ]]; then
    from=backup; to=.
    check "$page" "$old_page"
    check "$conf" "$old_conf"
    if [[ ! -e backup && ! -L backup ]]; then
        mkdir -m700 backup
        cp -p "$page" backup/revive.html
        cp -p "$conf" backup/https.conf
    fi
else
    from=.; to=backup
    check "$page" "$(sha revive.html)"
    check "$conf" "$(sha https.conf)"
fi
[[ -d backup && ! -L backup ]] || fail 'missing or unsafe backup'
check backup/revive.html "$old_page"
check backup/https.conf "$old_conf"

# Only the script hash list may change, not any other Nginx directive.
hashes=$(sed -n 's/.*; script-src \([^;]*\);.*/\1/p' https.conf)
token="'sha256-[A-Za-z0-9+/]{43}='"
pattern="^$token( $token)*$"
[[ $hashes =~ $pattern ]] || fail 'invalid script hash list'
sed "s|; script-src [^;]*;|; script-src $hashes;|" backup/https.conf | cmp - https.conf || fail 'unexpected config change'

probe() {
    local status
    status=$(curl -q --noproxy '*' --resolve "$ip:443:127.0.0.1" --max-time 4 -fsS \
        -D "$work/headers" -o "$work/body" -w '%{remote_ip} %{http_code}' "https://$ip$1") || return 1
    [[ $status == '127.0.0.1 200' && $(sha "$work/body") == "$2" &&
       $(sed -n 's/\r$//;s/^Content-Security-Policy: //Ip' "$work/headers") == "$3" ]]
}
verify() {
    local csp rev i
    csp=$(sed -n 's/^ *add_header Content-Security-Policy "\(.*\)" always;$/\1/p' "$1") || return 1
    rev=$(sha "$2/revive.html") || return 1
    [[ -n $csp ]] || return 1
    for i in {1..12}; do
        if probe / "$index_sha" "$csp" && probe /revive "$rev" "$csp"; then
            echo "HTTPS OK: / $index_sha /revive $rev CSP=$1"
            return 0
        fi
        sleep 0.4
    done
    echo "HTTPS body, status or CSP mismatch: $1" >&2
    return 1
}
replace() {
    local stage
    stage=$(mktemp "$2.XXXXXXXX") || return 1
    install -m644 "$1" "$stage" && mv -fT "$stage" "$2" || { rm -f "$stage"; return 1; }
}
publish() {
    replace "$1" "$conf" && nginx -t && systemctl reload nginx && verify "$1" "$2"
}
finish() {
    local rc=$?
    trap - EXIT
    trap '' INT TERM HUP
    set +e
    if (( dirty )); then
        echo 'Switch failed; restoring previous version' >&2
        if cmp -s "$conf" "$to/https.conf"; then publish "$work/bridge" "$to"; fi
        replace "$from/revive.html" "$page"
        if publish "$from/https.conf" "$from" && cmp -s "$from/revive.html" "$page"; then
            echo 'Previous version restored and verified' >&2
        else
            echo 'ERROR: restore not verified; manual check required' >&2
        fi
    fi
    rm -f "$work/headers" "$work/body" "$work/bridge"
    rmdir "$work"
    exit "$rc"
}

dirty=0
work=$(mktemp -d .switch.XXXXXXXX)
trap finish EXIT
trap 'exit 130' INT TERM HUP
nginx -t
verify "$from/https.conf" "$from"
# Wait for workers serving both hash sets before atomically changing the page.
sed "s|; script-src |; script-src $hashes |" backup/https.conf > "$work/bridge"
dirty=1
publish "$work/bridge" "$from"
replace "$to/revive.html" "$page"
publish "$to/https.conf" "$to"
dirty=0
echo "OK $1"
