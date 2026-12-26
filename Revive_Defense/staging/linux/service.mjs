// Test fixture, only for the transient network and synthetic credentials in run.sh.
import { serveAgent, serveStore, listenEntry } from '../../runtime/pipe.mjs';
import { join } from 'node:path';
import { readFileSync, writeFileSync, appendFileSync, lstatSync, existsSync } from 'node:fs';
import { localControl } from '../../control.mjs';
import { protect } from '../../defend.mjs';
import { frontProxy } from '../../standalone/https-origin.mjs';

const [role, dir, fault = 'none'] = process.argv.slice(2);
const ip = '192.0.2.20', origin = 'https://' + ip;
const site = {id:dir.split('-')[0].slice(5), origin, fixedIPv4:ip};
const service = role === 'agent' ? 'agent' : 'store';
if (!['agent', 'store', 'combined'].includes(role) ||
    (fault !== 'none' && !(role === 'store' && ['disconnect', 'timeout', 'mismatch', 'quota'].includes(fault))) ||
    !new RegExp('^/run/rvt[0-9a-f]{10}-' + service + '$').test(dir) ||
    process.platform !== 'linux' || !process.getuid() || !readFileSync('/proc/net/dev','utf8').trim().split('\n').slice(2).every(x=>x.trim().startsWith('lo:')))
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
  const agent = await serveAgent(site,{historyFile, link:secret('link'), front:secret('front')});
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
    close = await listenEntry(server, site, front);
    control = await localControl(socketDir, policy);
  } else {
    const [handle] = server.listeners('request');
    server.off('request', handle);
    server.on('request', async (req, res) => {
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
      if (fault === 'quota' && req.method === 'GET' && req.url === '/api/revive/session')
        return res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({error:'操作过于频繁，请稍后再试。'}));
      if (fault === 'mismatch' && req.url === '/api/revive/shop')
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"unexpected":"fixture"}');
      return handle.call(server, req, res);
    });
    const { readModel, storeReview } = await import('../../runtime/review.mjs');
    const { settings } = await import('../../../Citadel_Workbench/live/settings.mjs');
    const review = storeReview(()=>readModel(settings,store,{}),async (url,options)=>{
      // Only the fixture accepts this synthetic model credential. Never contact a provider.
      const {messages}=JSON.parse(options.body);
      const facts=JSON.parse(messages[1].content);
      if(url!=='https://api.deepseek.com/chat/completions'||options.redirect!=='error'||
        !/^Bearer sk-[a-f0-9]{32}$/.test(options.headers.Authorization)||
        Object.keys(facts).sort().join()!=='counts,hours,total,truncated'||facts.counts.request!==1)
        throw Error('Unexpected review');
      return Response.json({choices:[{finish_reason:'stop',message:{content:'{"choice":"format"}'}}]});
    });
    close = await serveStore(app,site,secret('link'),review);
  }
}
writeFileSync(join(dir, 'ready'), String(process.pid), { mode: 0o600 });
process.once('SIGTERM', async () => {
  control?.close();
  await close();
  writeFileSync(join(dir, 'stopped'), String(process.pid), { mode: 0o600 });
});
