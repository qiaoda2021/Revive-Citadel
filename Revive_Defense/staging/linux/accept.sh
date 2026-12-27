#!/usr/bin/env bash
# Read a trusted pack.mjs archive on stdin. Supply its independently checked digest.
set -euo pipefail
umask 077
[[ $EUID == 0 && $# == 1 && $1 =~ ^[0-9a-f]{64}$ ]]
box=$(mktemp -d /run/revive-check.XXXXXXXX)
[[ "$box" =~ ^/run/revive-check\.[a-zA-Z0-9]{8}$ && $(stat -c '%u:%a' "$box") == 0:700 ]]
trap 'rm -rf --one-file-system -- "$box"' EXIT
trap 'exit 1' HUP INT TERM
head -c 1048577 >"$box/code.tgz"
[[ $(stat -c %s "$box/code.tgz") -le 1048576 ]]
echo "$1  $box/code.tgz" | sha256sum -c --status
mkdir -m 755 "$box/src"
tar -xzf "$box/code.tgz" --no-same-owner --no-same-permissions -C "$box/src"
[[ -z $(find "$box/src" ! -type f ! -type d -print -quit) ]]
[[ $(find "$box/src" -type f -links 1 | wc -l) == 51 ]]
find "$box/src" -type d -exec chmod 755 {} +
find "$box/src" -type f -exec chmod 644 {} +
bash "$box/src/Revive_Defense/staging/linux/run.sh"
