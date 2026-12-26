// Test fixture, only for the transient network and synthetic credentials in run.sh.
import { once } from 'node:events';
import { timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { readFileSync, writeFileSync, appendFileSync, lstatSync, existsSync } from 'node:fs';
import { localControl } from '../../control.mjs';
import { protect } from '../../defend.mjs';
import { startAgent } from '../../standalone/agent.mjs';
import { frontProxy } from '../../standalone/https-origin.mjs';

const [role, dir, fault = 'none'] = process.argv.slice(2);
const ip = '192.0.2.20', origin = 'https://' + ip, loopback = '127.0.0.1';
const service = role === 'agent' ? 'agent' : 'store';
if (!['agent', 'store', 'combined'].includes(role) ||
    (fault !== 'none' && !(role === 'store' && ['disconnect', 'timeout', 'mismatch'].includes(fault))) ||
    !new RegExp('^/run/rvt[0-9a-f]{10}-' + service + '$').test(dir) ||
    process.platform !== 'linux' || !process.getuid() || Object.keys(networkInterfaces()).join() !== 'lo')
  throw Error('Isolated Linux fixture required');
process.umask(0o077);
const st = lstatSync(dir);
if (!st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o777) !== 0o700)
  throw Error('Unexpected scratch directory');
const credential = name => readFileSync(join(process.env.CREDENTIALS_DIRECTORY, name));
function secret(name) {
  const text = credential(name).toString().trim();
  if (!/^[\w-]{43}$/.test(text)) throw Error('Invalid fixture credential');
  return text;
}
globalThis.fetch = async () => { throw Error('No external models in this test'); };
const historyFile = join(dir, 'defense.sqlite');
const store = join(dir, 'store.sqlite');
const setupFile = join(dir, 'setup.key');
const options = { origin, historyFile };
const socketDir = process.env.RUNTIME_DIRECTORY;
if (role !== 'store' && socketDir !== dir.replace(/-(agent|store)$/, '-control'))
  throw Error('Separate transient control directory required');
let close, control;
if (role === 'agent') {
  if (existsSync(store) || existsSync(setupFile) || !existsSync(historyFile) ||
      existsSync(join(process.env.CREDENTIALS_DIRECTORY, 'revive-ai'))) throw Error('Unexpected agent scope');
  const agent = await startAgent({
    port: 14318, secret: secret('link'), cookieName: '__Host-revive',
    // Trusted fixture services share a private loopback. The client cannot bind.
    available: () => true
  }, { ...options, fixedIPv4: ip, proxySecret: secret('front'), port: 14317 });
  control = await localControl(socketDir, agent.policy);
  close = agent.close;
} else {
  const { workspace } = await import('../../../Citadel_Workbench/live/server.mjs');
  if (credential('revive-ai').length !== 32) throw Error('Test master missing');
  if (!existsSync(store)) {
    if (role !== 'combined' || existsSync(historyFile)) throw Error('Missing fixture store');
    writeFileSync(setupFile, secret('setup'), { flag: 'wx', mode: 0o600 });
  } else if (role === 'store' ? existsSync(historyFile) : !existsSync(historyFile)) {
    throw Error('History handoff incomplete');
  }
  const app = workspace({ origin, filename: store, setupFile, ai: {}, interval: 0 });
  const { server } = app;
  if (role === 'combined') {
    const policy = protect(app, options);
    const front = frontProxy(origin, secret('front'), undefined, ip);
    server.prependListener('request', front.authenticate);
    server.prependListener('checkContinue', front.authenticate);
    control = await localControl(socketDir, policy);
  } else {
    const expected = Buffer.from(secret('link'));
    const [handle] = server.listeners('request');
    server.off('request', handle);
    server.on('request', (req, res) => {
      const value = Buffer.from(req.headers['x-revive-link'] || '');
      if (value.length !== expected.length || !timingSafeEqual(value, expected) ||
          req.socket.remoteAddress !== loopback || req.headers['x-real-ip'] !== loopback ||
          req.headers['x-revive-proxy'] !== undefined || req.headers['x-forwarded-for'] !== undefined)
        return res.writeHead(403, { Connection: 'close' }).end();
      delete req.headers['x-revive-link'];
      // Faults are selected only by the isolated test supervisor, never by HTTP.
      if (fault === 'disconnect' && req.method === 'POST' && req.url === '/api/revive/order') {
        const count = join(dir, 'deliveries');
        appendFileSync(count, 'D');
        res.writeHead = status => {
          if (status === 200) appendFileSync(count, 'C');
          res.destroy();
          return res;
        };
      }
      if (fault === 'timeout' && req.url === '/api/revive/session') return;
      if (fault === 'mismatch' && req.url === '/api/revive/shop')
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"unexpected":"fixture"}');
      handle.call(server, req, res).catch(() => res.destroy());
    });
  }
  server.listen(role === 'store' ? 14318 : 14317, loopback);
  await once(server, 'listening');
  close = () => new Promise(resolve => server.close(resolve));
}
writeFileSync(join(dir, 'ready'), String(process.pid), { mode: 0o600 });
process.once('SIGTERM', async () => {
  control?.close();
  await close();
  writeFileSync(join(dir, 'stopped'), String(process.pid), { mode: 0o600 });
});
