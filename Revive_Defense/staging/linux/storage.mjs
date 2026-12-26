// A private 2 MiB tmpfs mounted by the transient unit. Never fill a host filesystem.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { statfsSync, mkdtempSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { protect } from '../../defend.mjs';

const mount = '/mnt';
const budget = 2 * 1024 * 1024;
const { type, bsize, blocks } = statfsSync(mount);
assert.equal(type, 0x01021994);
assert.equal(blocks * bsize, budget);
assert.ok(readFileSync('/proc/self/mountinfo', 'utf8').split('\n')
  .some(line => line.split(' ')[4] === mount && line.includes(' - tmpfs ')));
assert.ok(process.getuid() && Object.keys(networkInterfaces()).join() === 'lo');
const privateDir = mkdtempSync(join(mount, 'fixture-'));
const filler = join(privateDir, 'reserved');
const server = createServer((_req,res) => res.writeHead(200).end('{}'));
const auth = {current: () => ({role:'owner'})};
const control = protect({server,auth},{historyFile:join(privateDir,'events.sqlite')});
server.listen(14319,'127.0.0.1');
await once(server,'listening');
try {
  const get = action => fetch('http://127.0.0.1:14319/api/revive/' + action,
    {signal:AbortSignal.timeout(4000)});
  assert.equal((await get('defense')).status,200);
  assert.throws(() => writeFileSync(filler,Buffer.alloc(budget,1),{flag:'wx'}), {code:'ENOSPC'});
  assert.equal(statfsSync(mount).bavail,0);
  assert.equal((await get('state?hours=12')).status,400);
  const unavailable = await get('defense');
  assert.equal(unavailable.status,503);
  assert.deepEqual(Object.keys(await unavailable.json()),['error']);
  assert.equal((await get('session')).status,200);
  assert.equal(control.snapshot().totals.blocked,1);
  unlinkSync(filler);
  const recovered = await get('defense');
  assert.equal(recovered.status,200);
  const result = await recovered.json();
  assert.equal(result.total,1);
  assert.equal(result.latest[0].kind,'request');
  assert.equal(result.truncated,false);
  console.log('OK private 2 MiB tmpfs full: rejection preserved, history 503 then 1 event after recovery');
} finally {
  server.close();
  server.closeAllConnections();
}
