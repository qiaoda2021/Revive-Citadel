#!/bin/bash
set -euo pipefail
cd /root/revive-ai-1226
umask 077
test "$(hostname -s)" = ser9h3qltdj34
sha256sum --quiet -c Revive_Defense/deploy/expected.sha256
cmp Revive_Defense/deploy/90-revive-defense.conf /etc/systemd/system/revive.service.d/90-revive-defense.conf
test ! -e /opt/revive/app/settings.mjs
test ! -e /etc/revive/ai.master
test ! -e /var/lib/revive/store.sqlite.ai-key
mkdir -m700 previous
cp -p /etc/systemd/system/revive.service /opt/revive-defense/defend.mjs previous/
cp -a /opt/revive/app previous/
/opt/revive/node --input-type=module -e "import {DatabaseSync,backup} from 'node:sqlite'; const db=new DatabaseSync('/var/lib/revive/store.sqlite',{readOnly:true}); await backup(db,'previous/store.sqlite'); db.close()"
chmod 600 previous/store.sqlite
testdir=$(mktemp -d /opt/revive-ai-test-XXXXXX)
trap 'rm -r -- "$testdir"' EXIT
cp -r Citadel_Workbench Revive_Defense "$testdir/"
chmod -R a+rX "$testdir"
cd "$testdir"
systemd-run --unit=revive-ai-test --quiet --wait --pipe --collect -p DynamicUser=yes -p ProtectHome=yes -p PrivateTmp=yes -p PrivateNetwork=yes -p ProtectSystem=strict -p InaccessiblePaths=/var/lib/revive -p WorkingDirectory="$testdir" /opt/revive/node --test --test-reporter=dot Citadel_Workbench/live/*.test.mjs Revive_Defense/*.test.mjs
install -d -m700 /etc/revive
openssl rand -out /etc/revive/ai.master 32
chmod 600 /etc/revive/ai.master
systemd-run --unit=revive-ai-credential-test --quiet --wait --pipe --collect -p DynamicUser=yes -p PrivateTmp=yes -p PrivateNetwork=yes -p InaccessiblePaths=/var/lib/revive -p WorkingDirectory="$testdir/Citadel_Workbench/live" -p LoadCredential=revive-ai:/etc/revive/ai.master /opt/revive/node --input-type=module -e "
import {DatabaseSync} from 'node:sqlite';
import {settings} from './settings.mjs';
import {existsSync} from 'node:fs';
const s=settings(new DatabaseSync('/tmp/test.sqlite'),'/tmp/test.sqlite',{});
const key='sk-'+crypto.randomUUID();
s.change({action:'save',key,model:'deepseek-flash',enabled:true,revision:0});
if(s.current().key!==key||existsSync('/tmp/test.sqlite.ai-key'))throw Error('Credential test failed');
console.log('CREDENTIAL_OK')"
echo STAGE_OK
