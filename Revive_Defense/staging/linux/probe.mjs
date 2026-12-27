// Non-root TLS client. Keep all tokens inside the short-lived client's private directory.
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { createServer,createConnection } from 'node:net';
import { once } from 'node:events';
import { readFileSync, writeFileSync, lstatSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const [step, dir, namespace] = process.argv.slice(2);
const host = '127.0.0.1', ip = '192.0.2.20', origin = 'https://' + ip;
const prefix = '/api/revive/', cookies = {};
let test = 'isolation';
function request(path, { role, data, port = 18443, extra = {} } = {}) {
  const secure = port === 18443;
  const body = data && Buffer.from(JSON.stringify(data));
  const headers = { host: ip, 'x-real-ip': 'ignored', 'x-forwarded-for': 'ignored',
    'x-forwarded-proto': 'http', 'x-revive-proxy': 'ignored', 'x-revive-link': 'ignored', ...extra };
  if (role && cookies[role]) headers.cookie = cookies[role];
  if (body) Object.assign(headers, { origin, 'content-type': 'application/json', 'content-length': body.length });
  return new Promise((resolve, reject) => {
    const tls = secure ? {
      ca: readFileSync(join(process.env.CREDENTIALS_DIRECTORY, 'cert')),
      servername: '', rejectUnauthorized: true, checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert)
    } : {};
    const req = (secure ? https : http).request({
      host, port, path, headers, method: body ? 'POST' : 'GET',
      agent: false, signal: AbortSignal.timeout(32000), ...tls
    }, async res => {
      try {
        if (secure) assert.equal(res.socket.authorized, true);
        const chunks = [];
        for await (const part of res) chunks.push(part);
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
      } catch (err) { reject(err); }
    });
    req.on('error', reject);
    req.end(body);
  });
}
async function call(role, action, data, expected = 200) {
  test = action + ' HTTP ' + expected;
  const extra=action==='defense-review'?{'x-revive-user':role==='owner'?'1':'2'}:{};
  const { status, headers, body } = await request(prefix + action, { role, data, extra });
  assert.equal(status, expected);
  assert.equal(headers['cache-control'], 'no-store');
  if (action === 'session' && status === 200) assert.equal(headers['x-revive-defense'], '1');
  const value = headers['set-cookie'];
  if (status === 200 && ['setup','register','logout'].includes(action)) {
    assert.equal(value?.length, 1);
    if (action === 'logout') assert.equal(value[0], '__Host-revive=; Path=/; SameSite=Strict; HttpOnly; Max-Age=0; Secure');
    else {
      assert.match(value[0], /^__Host-revive=[\w-]{43}; Path=\/; SameSite=Strict; HttpOnly; Max-Age=28800; Secure$/);
      cookies[role] = value[0].split(';')[0];
    }
  } else assert.equal(value, undefined);
  const json = JSON.parse(body);
  if (status >= 500) assert.deepEqual(json, { error: '服务暂时不可用，请稍后再试。' });
  return json;
}
async function events(count, kind) {
  const feed = await call('owner', 'defense?hours=6');
  assert.equal(feed.truncated, false);
  assert.equal(feed.total, count);
  assert.equal(feed.latest.length, count);
  for (const [i, entry] of feed.latest.entries()) {
    assert.equal(entry.id, count - i);
    assert.deepEqual(Object.keys(entry).sort(), ['at','group','id','kind','status','version']);
  }
  if (kind) assert.equal(feed.latest[0].kind, kind);
  const day = await call('owner', 'defense?hours=24');
  assert.deepEqual(day.latest, feed.latest);
  return feed.latest;
}
async function compareAssets() {
  for (const file of ['index.html','app.js','app.css']) {
    test = file;
    const res = await request(file === 'index.html' ? '/revive' : '/revive/' + file);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, readFileSync(new URL('../../../Citadel_Workbench/live/' + file, import.meta.url)));
    assert.ok(res.headers['content-security-policy'].includes("frame-ancestors 'none'"));
  }
  for (const [file, type] of [['index.html','text/html'],['app.js','text/javascript'],['app.css','text/css']]) {
    test = 'console ' + file;
    const path = '/revive/security/' + (file === 'index.html' ? '' : file);
    const res = await request(path);
    const expected = readFileSync(new URL('../../console/' + file, import.meta.url),'utf8')
      .replaceAll('"/revive/app.', '"/revive/security/app.');
    assert.equal(res.status,200);
    assert.equal(res.headers['cache-control'],'no-store');
    assert.equal(res.headers['content-type'].split(';')[0], type);
    assert.ok(res.headers['content-security-policy'].includes("frame-ancestors 'none'"));
    assert.equal(res.body.toString(),expected);
  }
  assert.equal((await request('/revive/security/preview.cjs')).status,404);
}
async function readViews() {
  await call(null, 'defense', null, 401);
  await call('buyer', 'defense', null, 403);
  const views = [];
  for (const role of ['owner','buyer',null]) {
    const session = await call(role, 'session');
    assert.equal(session.user?.role, role === 'buyer' ? 'member' : role ?? undefined);
    views.push({ session, shop: await call(role, 'shop') });
  }
  return views;
}
async function timings() {
  const samples = [];
  for (let n = 0; n < 10; n++) {
    const start = performance.now();
    await call('buyer', 'shop');
    samples.push(performance.now() - start);
  }
  samples.sort((a,b) => a-b);
  console.log(step, 'HTTPS shop n=10 median_ms=' + ((samples[4]+samples[5])/2).toFixed(1),
    'max_ms=' + samples.at(-1).toFixed(1));
}
async function run() {
  assert.ok(process.getuid() && /^\/run\/rvt[0-9a-f]{10}-client$/.test(dir));
  const pipe=role=>'/run/revive-'+dir.split('-')[0].slice(5)+'-'+role+'/http.sock';
  async function noReplacement(role){
    const socket=createServer();
    try {
      socket.listen(pipe(role));
      await assert.rejects(once(socket,'listening'), err => ['EPERM','EACCES','EROFS','ENOENT'].includes(err.code));
    } finally { socket.close(); }
  }
  assert.equal(readlinkSync('/proc/self/ns/net'), namespace);
  assert.deepEqual(readFileSync('/proc/net/dev','utf8').trim().split('\n').slice(2)
    .map(line => line.split(':')[0].trim()), ['lo']);
  assert.equal(lstatSync(dir).uid, process.getuid());
  const file = join(dir, 'state');
  const data = step === 'before' ? {} : JSON.parse(readFileSync(file, 'utf8'));
  Object.assign(cookies, data.cookies);
  if (step === 'before') {
    test = 'TLS readiness';
    for (let n=0;;n++) {
      try { assert.equal((await request('/revive')).status, 200); break; }
      catch (err) { if (err.code !== 'ECONNREFUSED' || n >= 20) throw err; await wait(100); }
    }
    await compareAssets();
    const key = readFileSync(join(process.env.CREDENTIALS_DIRECTORY, 'setup'), 'utf8').trim();
    await call('owner','setup', { key, name:'演练店主', password: randomUUID() });
    await call('owner','ai-settings',{action:'save',model:'deepseek-flash',key:'sk-'+randomUUID().replaceAll('-',''),enabled:true,revision:0});
    await call('buyer','register', { name:'演练顾客', password: randomUUID() });
    await call('owner','product', { name:'测试围巾', stock:3, cents:12900, active:true });
    const [item] = (await call('buyer','shop')).products;
    await call('buyer','favorite', { id:item.id, saved:true });
    await call(null, 'state?hours=12', null, 400);
    data.initial = await readViews();
    data.history = await events(1, 'request');
    await timings();
  } else if (step === 'split') {
    await compareAssets();
    assert.deepEqual(await readViews(), data.initial);
    assert.deepEqual(await events(1), data.history);
    await timings();
    test = 'unpaired callers';
    for(const role of ['origin','entry']){
      const socket=createConnection({path:pipe(role)});
      try {await assert.rejects(once(socket,'connect'),err=>err.code==='EACCES');}
      finally{socket.destroy()}
    }
    for(const port of [14317,14318])await assert.rejects(request(prefix+'session',{port}),err=>err.code==='ECONNREFUSED');
    assert.equal((await request('/revive', { extra:{host:'wrong.example.test'} })).status, 403);
    await events(1,'request');
    const reportFeed=await call('owner','defense?hours=6');
    assert.equal(reportFeed.analysis.source,'local');
    const query={hours:6,latestId:1,total:1};
    await call(null,'defense-review',query,401);
    await call('buyer','defense-review',query,403);
    await call('owner','defense-review',{...query,latestId:2},409);
    await call('owner','defense-review',{...query,text:'ignored'},400);
    const insight=await call('owner','defense-review',query);
    assert.equal(insight.analysis.source,'ai');
    await call('owner','defense-review',query,429);
    console.log('OK authorized local analysis and simulated model, identity, staleness, throttling');
    await call(null,'state?hours=12',null,400);
    await events(2,'request');
    const [{ id, version }] = (await call('buyer','shop')).products;
    await call('buyer','order',{id,version},503);
    const mine = await call('buyer','shop');
    assert.equal(mine.orders.length,1);
    assert.equal(mine.products[0].stock,2);
    assert.equal(mine.products[0].version,version+1);
    assert.equal(mine.orders[0].cents,12900);
    assert.deepEqual(mine.favorites,[id]);
    await call('owner','product',{...mine.products[0], cents:16900});
    await call('buyer','return',{id:mine.orders[0].id,reason:'尺码不合适'});
    const report = await call('owner','report?hours=24');
    assert.equal(report.traffic.filter(r => r.endpoint === 'order').length,1);
    data.final = await readViews();
    assert.equal(data.final[1].shop.orders[0].status, 'requested');
    assert.equal(data.final[1].shop.orders[0].cents,12900);
    assert.equal(data.final[1].shop.products[0].cents,16900);
    assert.equal(data.final[2].shop.orders.length,0);
    await events(2);
    const started = performance.now();
    await call(null, 'state?hours=12', null, 400);
    data.history = await events(3, 'request');
    console.log('new event visible_ms=' + (performance.now()-started).toFixed(1));
  } else if (step === 'down') {
    test = 'store pipe protection';
    await noReplacement('origin');
    for (const action of ['session','shop','defense']) await call('owner',action,null,503);
  } else if (step === 'agent-down') {
    test = 'Nginx never falls back to store';
    await noReplacement('entry');
    for (const action of ['session','shop','defense']) {
      const res = await request(prefix + action, { role:'owner' });
      assert.equal(res.status,502);
      assert.equal(res.headers['set-cookie'],undefined);
    }
  } else if (step === 'quota') {
    // Only the public session route is throttled. Internal identity checks
    // must still enforce the caller's role without consuming that quota.
    await call('owner','session',null,429);
    assert.deepEqual(await call('buyer','shop'),data.final[1].shop);
    await call('buyer','defense',null,403);
    assert.deepEqual(await events(3),data.history);
    console.log('OK public session 429, private identity, order visibility and history unchanged');
  } else if (step === 'timeout') {
    const start = performance.now();
    await call('owner','session',null,503);
    const ms = performance.now()-start;
    assert.ok(ms>19000 && ms<29000);
    console.log('upstream timeout_ms=' + ms.toFixed(1));
  } else if (step === 'mismatch') {
    await call('buyer','shop',null,502);
    const changed = await events(4,'egress');
    assert.deepEqual(changed.slice(1), data.history);
    data.history = changed;
  } else if (step === 'restart' || step === 'rollback') {
    await compareAssets();
    assert.deepEqual(await readViews(), data.final);
    assert.deepEqual(await events(4),data.history);
    if (step === 'rollback') {
      const order = data.final[1].shop.orders[0];
      await call('owner','decision',{id:order.id,accept:true});
      const mine = await call('buyer','shop');
      assert.equal(mine.orders[0].status,'returned');
      assert.equal(mine.products[0].stock,3);
      assert.equal(mine.orders[0].cents,12900);
      await call(null,'state?hours=12',null,400);
      assert.deepEqual((await events(5)).slice(1),data.history);
      await call('owner','logout',{});
      await call('owner','defense',null,401); // deliberately reuse the now revoked token
      assert.equal((await call('owner','session')).user,null);
    }
  } else throw Error();
  if (['before','split','mismatch'].includes(step))
    writeFileSync(file,JSON.stringify({...data,cookies}),{mode:0o600});
  console.log('OK', step);
}
try { await run(); }
catch (err) {
  console.error('FAIL',step,test,err.code || 'check');
  process.exitCode=1;
}
