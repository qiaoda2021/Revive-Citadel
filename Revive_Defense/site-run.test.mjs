import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFileSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {isolated} from './staging/run.mjs';
import {stageSite,verifyBundle} from './site/pack.mjs';
import {startSite} from './site/server.mjs';
import {preflight, startTrial} from './site/trial.mjs';
import {records} from './site/records.mjs';

const sample = name => readFileSync(new URL('./onboarding/sites/samples/' + name, import.meta.url));
const manifest = JSON.parse(sample('pages.json'));
const full = {passed:0,request:0,integrity:0,limited:0,failure:0};
const host = '127.0.0.1';

test('站点包无需商城与数据库即可演练，密钥不会覆盖，版本混装时停止', () => {
  isolated(dir => {
    const folder = join(dir,'site');
    const result = stageSite(folder);
    assert.equal(result.files,20);
    assert.throws(() => stageSite(folder));
    const sums = readFileSync(join(folder,'SHA256SUMS'),'utf8');
    assert.doesNotMatch(sums,/Citadel_Workbench|\.key|\.sqlite|shop\.tgz|node_modules/i);
    const run = (...args) => spawnSync(process.execPath,['Revive_Defense/site/start.mjs',...args],
      {cwd:folder,windowsHide:true,timeout:15000,encoding:'utf8'});
    assert.equal(run('check').status,0);
    const key = join(dir,'front.key');
    const generated = run('key',key);
    assert.equal(generated.status,0);
    const secret = readFileSync(key,'utf8');
    assert.match(secret,/^proxy_set_header X-Revive-Proxy [\w-]{43};\n$/);
    assert.ok(!(generated.stdout+generated.stderr).includes(secret.split(' ')[2].slice(0,43)));
    assert.equal(run('key',key).status,1);
    assert.ok(readFileSync(key,'utf8') === secret);
    writeFileSync(join(folder,'Revive_Defense/site/console/app.css'),'invalid');
    assert.throws(() => verifyBundle(folder));
    assert.equal(run('check').status,1);
  });
});

test('连续演练不修改真实限流策略，重复启动同一轮只执行一次，恢复证据按路径显示', async t => {
  const app = await startTrial();
  t.after(app.close);
  for (let i=1; i<8; i++) await Promise.all([app.exercise(),app.exercise()]);
  const response = await fetch('http://' + host + ':' + app.consolePort + '/api/revive/site?hours=6', {
    headers:{Authorization:'Bearer ' + app.accessCode}
  });
  const result = await response.json();
  assert.equal(result.mode,'trial');
  assert.deepEqual(result.counts,{...full,passed:16,request:8,integrity:8});
  assert.ok(result.latest.every(row => row.kind === 'integrity' ? row.verifiedLater : !row.verifiedLater));
});

test('接入预检查全部批准文件，逐项报告不一致且不修改原站点', async t => {
  const calls = [];
  const origin = createServer((req,res) => {
    calls.push(req.url);
    if (req.url === '/about.html') return res.end('changed');
    res.end(sample(req.url === '/' ? 'public/index.html' : 'public/assets/site.css'));
  });
  origin.listen(0,host);
  await once(origin,'listening');
  t.after(() => new Promise(resolve => origin.close(resolve)));
  const {port} = origin.address();
  const result = await preflight(manifest,port);
  assert.deepEqual(result,{checked:3,failures:[{path:'/about.html',status:502}]});
  assert.deepEqual(calls,manifest.routes.map(r => r.path));
  assert.ok(origin.listening);
});

test('入口端口被占用时收回控制台，重开后旧码不能使用', async t => {
  const make = options => startSite({
    manifest, proxySecret:randomBytes(32).toString('base64url'), upstreamPort:11800, ...options
  });
  const first = await make();
  const {consolePort,accessCode} = first;
  await first.close();
  await assert.rejects(make({port:consolePort,consolePort}),{code:'EADDRINUSE'});
  const second = await make({consolePort});
  t.after(second.close);
  const api = 'http://' + host + ':' + consolePort + '/api/revive/site?hours=24';
  for (const [token, expected] of [[accessCode,401],[second.accessCode,200]]) {
    const reply = await fetch(api,{headers:{Authorization:'Bearer ' + token}});
    assert.equal(reply.status,expected);
    await reply.text();
  }
});

test('统计以同一时钟过滤 6/24 小时，区分本路径恢复、再次故障、其他文件和入口拒绝', t => {
  const hour = 3600000, now = 400 * hour;
  const log = records();
  const time = t.mock.method(Date,'now',() => now - 10 * hour);
  log.add('request','path',404,null);
  time.mock.mockImplementation(() => now + 100);
  log.add('passed',null,200,'/future.html');
  time.mock.mockImplementation(() => now);
  log.add('integrity','changed',502,'/');
  log.add('passed',null,200,'/other.html');
  assert.equal(log.read(6).latest[0].verifiedLater,false);
  log.add('passed',null,200,'/');
  log.add('request','method',405,'/');
  assert.equal(log.read(6).latest[1].verifiedLater,true);
  log.add('failure','timeout',504,'/');
  assert.equal(log.read(6).latest[2].verifiedLater,false);
  assert.deepEqual(log.read(6).counts,{...full,passed:2,request:1,integrity:1,failure:1});
  assert.deepEqual(log.read(24).counts,{...full,passed:2,request:2,integrity:1,failure:1});
});

test('内存达到上限后只显示留存统计，最近一百条按写入顺序排列', t => {
  const now = 400 * 3600000;
  const time = t.mock.method(Date,'now',() => now);
  const log = records();
  for (let i=0; i<50001; i++) log.add('limited','rate',429,null);
  const report = log.read(6);
  assert.equal(report.truncated,true);
  assert.equal(report.counts.limited,50000);
  assert.equal(report.latest.length,100);
  assert.equal(report.latest[0].id,50001);
  assert.equal(report.latest.at(-1).id,49902);
  time.mock.mockImplementation(() => now + 7 * 3600000);
  assert.equal(log.read(6).truncated,false);
  assert.equal(log.read(24).truncated,true);
  assert.deepEqual(log.read(6).counts,full);
});
