import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { settings } from '../../Citadel_Workbench/live/settings.mjs';
import { protect } from '../defend.mjs';
import { frontProxy } from '../standalone/https-origin.mjs';
import { advise } from '../advisor/index.mjs';
import { readModel, storeReview } from './review.mjs';

const origin = 'https://store.example.test';
const proxy = 'P'.repeat(43);
const owner = { id: 17, role: 'owner', name: 'synthetic-owner' };
const member = { ...owner, role: 'member' };
const endpoint = '/api/revive/defense-review';
const fixtureModel = {
  model: 'deepseek-flash', key: 'synthetic-store-key',
  url: 'https://api.deepseek.com/chat/completions'
};
const summary = {
  hours: 6, total: 1, truncated: false,
  counts: { request: 1, egress: 0, cooldown: 0, rate: 0, busy: 0, capacity: 0, concurrency: 0 }
};
const provider = (content = '{"choice":"entry"}') => Response.json({
  id: 'synthetic-reply', choices: [{ finish_reason: 'stop', message: { content } }]
});

// Exercise the real request handlers on memory streams. No listen(), socket,
// store file or environment credentials. Every model transport is injected.
function reply() {
  return Object.assign(new EventEmitter(), {
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = headers;
      this.headersSent = true;
      return this;
    },
    end(data) {
      this.body = data && JSON.parse(data);
      this.writableEnded = true;
      this.emit('finish');
    }
  });
}

async function privateCall(handle, data, current = () => owner, uid = '17') {
  const bytes = Buffer.from(JSON.stringify(data));
  const req = Readable.from([bytes.subarray(0, 16), bytes.subarray(16)]);
  req.headers = { 'x-revive-user': uid };
  const res = reply();
  await handle(req, res, { current });
  return res;
}

function fixture(t, { enabled = true, send = () => provider(), config = () => fixtureModel } = {}) {
  const front = frontProxy(origin, proxy, 'S'.repeat(43));
  const state = { current: () => owner, requests: [], summaries: [], events: [], forwarded: 0 };
  const handle = storeReview(config, async (url, init) => {
    state.requests.push({ url, init });
    return send();
  });
  async function analyze(feed, req) {
    if (!req) return advise(feed);
    return advise(feed, { review: async data => {
      state.summaries.push(data);
      const result = await privateCall(handle, data, state.current, req.headers['x-revive-user']);
      if (result.statusCode !== 200) throw Error('Private review unavailable');
      return result.body;
    } });
  }
  const server = createServer((req, res) => { state.forwarded++; res.writeHead(500, {}).end(); });
  const control = protect({ server, auth: { current: () => state.current() } }, {
    origin, analyze: enabled ? analyze : undefined, onEvent: event => state.events.push(event)
  });
  t.after(() => {
    server.emit('close');
    assert.equal(state.forwarded, 0);
    assert.equal(control.snapshot().active, 0);
  });
  const [dispatch] = server.listeners('request');
  async function call({ path = endpoint, body, headers = {}, method = 'POST' } = {}) {
    const bytes = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body ?? {}));
    const req = Readable.from(method === 'POST' ? [bytes] : []);
    req.url = path;
    req.method = method;
    req.socket = { remoteAddress: '127.0.0.1' };
    req.headers = {
      host: front.host, 'x-real-ip': '192.0.2.17', 'x-forwarded-proto': 'https',
      'x-revive-proxy': proxy, 'x-revive-user': '17', cookie: 'synthetic-cookie',
      ...(method === 'POST' ? { origin, 'content-type': 'application/json', 'content-length': String(bytes.length) } : {}),
      ...headers
    };
    req.headersDistinct = { host: [front.host] };
    front.authenticate(req);
    const res = reply();
    await dispatch(req, res);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    if (res.statusCode >= 400) assert.deepEqual(Object.keys(res.body), ['error']);
    return res;
  }
  async function block() {
    assert.equal((await call({ method: 'GET', path: '/api/revive/state?hours=12' })).statusCode, 400);
  }
  async function read(hours = 6) {
    const result = await call({ method: 'GET', path: '/api/revive/defense?hours=' + hours });
    assert.equal(result.statusCode, 200);
    return result.body;
  }
  async function seed(hours) {
    await block();
    const feed = await read(hours);
    return { hours: feed.hours, latestId: feed.latest[0].id, total: feed.total };
  }
  return { state, call, control, block, read, seed };
}

test('轮询只走本地，店主主动复核才提交完整窗口的白名单汇总，建议不改变防护', async t => {
  const { state, call, control, read, seed } = fixture(t);
  const body = await seed();
  const feed = await read();
  assert.equal(feed.analysis.source, 'local');
  assert.equal(state.requests.length, 0);
  const before = control.snapshot();
  const res = await call({ body });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body), ['analysis']);
  const { analysis } = res.body;
  assert.equal(analysis.source, 'ai');
  assert.equal(analysis.impact, feed.analysis.impact);
  assert.equal(analysis.evidence, feed.analysis.evidence);
  assert.notEqual(analysis.next, feed.analysis.next);
  assert.deepEqual(state.summaries, [summary]);
  assert.equal(state.requests.length, 1);
  const [{ url, init }] = state.requests;
  assert.equal(url, fixtureModel.url);
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(init.headers, { Authorization: 'Bearer ' + fixtureModel.key, 'Content-Type': 'application/json' });
  const payload = JSON.parse(init.body);
  assert.equal(payload.model, fixtureModel.model);
  assert.equal(payload.messages.length, 2);
  assert.deepEqual(JSON.parse(payload.messages[1].content), summary);
  assert.doesNotMatch(JSON.stringify([payload, res.body, state.events]), /synthetic|192\.0\.2|example\.test|latestId|x-revive/i);
  const after = control.snapshot();
  assert.equal(after.profile, before.profile);
  assert.equal(after.version, before.version);
  assert.deepEqual(after.events, before.events);
  assert.equal((await read()).analysis.source, 'local');
  assert.equal(state.requests.length, 1);
});

test('未接入分析保持旧响应，浏览器不能访问内部复核通道', async t => {
  const { read, call, state } = fixture(t, { enabled: false });
  assert.equal(Object.hasOwn(await read(), 'analysis'), false);
  assert.equal((await call()).statusCode, 404);
  assert.equal((await call({ path: '/_revive/review' })).statusCode, 404);
  assert.equal(state.requests.length, 0);
});

test('匿名、顾客、身份服务中断或账号不匹配时不调用复核', async t => {
  const { state, call, seed } = fixture(t);
  const body = await seed();
  for (const [current, status] of [
    [() => null, 401], [() => member, 403], [() => { throw Error('synthetic-outage'); }, 503],
    [() => ({ ...owner, id: 22 }), 401]
  ]) {
    state.current = current;
    const res = await call({ body, headers: { 'x-revive-role': 'owner' } });
    assert.equal(res.statusCode, status);
    assert.doesNotMatch(JSON.stringify(res.body), /synthetic/);
  }
  state.current = () => owner;
  assert.equal((await call({ body, headers: { 'x-revive-user': undefined } })).statusCode, 401);
  assert.equal(state.summaries.length, 0);
  assert.equal(state.requests.length, 0);
});

test('代理校验来源、路径、方法和 256 字节上限，未授权的请求不会进入分析函数', async t => {
  for (const [args, status] of [
    [{ method: 'GET' }, 405], [{ method: 'HEAD' }, 405],
    [{ path: endpoint + '?hours=6' }, 400], [{ path: '/_revive/review' }, 404],
    [{ headers: { 'x-revive-proxy': 'invalid' } }, 403],
    [{ headers: { origin: 'https://other.example.test' } }, 403],
    [{ headers: { 'sec-fetch-site': 'cross-site' } }, 403],
    [{ headers: { 'content-type': 'text/plain' } }, 415],
    [{ headers: { 'content-length': undefined } }, 411],
    [{ body: ' '.repeat(257) }, 413]
  ]) {
    const { state, call } = fixture(t);
    assert.equal((await call(args)).statusCode, status);
    assert.equal(state.summaries.length, 0);
  }
});

test('拒绝伪造字段、非法时段和错误类型，没有记录或快照已过时时不提交', async t => {
  const { state, call, seed, block } = fixture(t);
  assert.equal((await call({ body: { hours: 24, latestId: 1, total: 1 } })).statusCode, 409);
  const input = await seed(24);
  for (const body of [
    '{', 'null', { ...input, hours: 12 }, { ...input, total: '1' },
    { ...input, latestId: 1.5 }, { ...input, counts: summary.counts }
  ]) assert.equal((await call({ body })).statusCode, 400);
  await block();
  assert.equal((await call({ body: input })).statusCode, 409);
  assert.equal(state.summaries.length, 0);
});

test('相同总数但最新事件编号不符时视为过时，复核期间出现新事件则丢弃结果', async t => {
  const { state, call, seed, block } = fixture(t, { send: async () => {
    await block();
    return provider();
  } });
  const body = await seed();
  assert.equal((await call({ body: { ...body, latestId: body.latestId + 1 } })).statusCode, 409);
  assert.equal(state.requests.length, 0);
  assert.equal((await call({ body })).statusCode, 409);
  assert.equal(state.requests.length, 1);
  assert.equal(state.events.length, 2);
});

test('请求起始后、提交模型前和返回时分别核对店主身份', async t => {
  for (const changed of [null, member, { ...owner, id: 18 }]) {
    const { state, call, seed } = fixture(t);
    const body = await seed();
    let checks = 0;
    state.current = () => ++checks === 1 ? owner : changed;
    assert.equal((await call({ body })).statusCode, 401);
    assert.equal(state.summaries.length, 0);
    const pending = fixture(t, { send: () => {
      pending.state.current = () => changed;
      return provider();
    } });
    const response = await pending.call({ body: await pending.seed() });
    assert.equal(response.statusCode, 401);
    assert.equal(pending.state.requests.length, 1);
  }
});

test('同时复核和十秒内再次复核均受限，正常浏览不触发额外模型请求', async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const { state, call, seed, read } = fixture(t, { send: async () => {
    entered.resolve();
    await release.promise;
    return provider();
  } });
  const body = await seed(24);
  const first = call({ body });
  const started = await Promise.race([entered.promise.then(() => true), first.then(() => false)]);
  assert.ok(started, '首次复核没有进入模型');
  try {
    const busy = await call({ body });
    assert.equal(busy.statusCode, 429);
    assert.equal(busy.headers['Retry-After'], '10');
    assert.equal((await read(24)).analysis.source, 'local');
  } finally { release.resolve(); }
  assert.equal((await first).statusCode, 200);
  assert.equal((await call({ body })).statusCode, 429);
  assert.equal(state.requests.length, 1);
  assert.equal(state.summaries[0].hours, 24);
});

test('店铺服务在收取数据前后独立校验身份，限制 512 字节，忽略敏感字段', async () => {
  const calls = [];
  const handle = storeReview(() => fixtureModel, (url, init) => {
    calls.push(init.body);
    return provider();
  });
  for (const current of [() => null, () => member, () => ({ ...owner, id: 19 })])
    assert.equal((await privateCall(handle, summary, current)).statusCode, 403);
  assert.equal((await privateCall(handle, { ...summary, extra: 'x'.repeat(513) })).statusCode, 403);
  let checks = 0;
  await assert.rejects(privateCall(handle, summary, () => ++checks === 1 ? owner : null));
  for (const bad of [{ ...summary, truncated: true }, { ...summary, total: 0 }, { ...summary, counts: {} }])
    await assert.rejects(privateCall(handle, bad));
  assert.equal(calls.length, 0);
  const reply = await privateCall(handle, { ...summary, latest: ['synthetic-note'], name: 'synthetic-id' });
  assert.equal(reply.statusCode, 200);
  assert.deepEqual(reply.body, { choice: 'entry' });
  assert.deepEqual(JSON.parse(JSON.parse(calls[0]).messages[1].content), summary);
  checks = 0;
  const late = await privateCall(handle, summary, () => ++checks < 3 ? owner : member);
  assert.equal(late.statusCode, 403);
  assert.equal(late.body, undefined);
});

test('只读配置沿用店铺选择，停用后不回退至环境凭据，缺行与异常均关闭连接', t => {
  // A read-only :memory: database starts empty. Seed its TEMP schema on
  // the first prepare only. The second database and settings() are real.
  function read(row, environment = fixtureModel) {
    let source;
    const prepare = DatabaseSync.prototype.prepare;
    t.mock.method(DatabaseSync.prototype, 'prepare', function(sql) {
      source = this;
      this.exec('PRAGMA temp_store=MEMORY; CREATE TEMP TABLE ai_settings(id,revision,model,enabled,secret)');
      if (row) prepare.call(this, 'INSERT INTO ai_settings VALUES(1,3,?,?,?)')
        .run('deepseek-v4-pro', row.enabled, row.secret);
      return prepare.call(this, sql);
    }, { times: 1 });
    try { return readModel(settings, ':memory:', environment); }
    finally { assert.equal(source.isOpen, false); }
  }
  assert.deepEqual(read({ enabled: 0, secret: null }), fixtureModel);
  for (const fields of [
    { key: '  ' }, { key: 'test\u0000key' }, { key: 'test\u007fkey' },
    { model: '' }, { url: 'http://invalid.example.test' }
  ]) assert.deepEqual(read({ enabled: 0, secret: null }, { ...fixtureModel, ...fields }), {});
  assert.deepEqual(read({ enabled: 0, secret: Buffer.alloc(32) }), {});
  assert.throws(() => read({ enabled: 1, secret: Buffer.alloc(32) }), { status: 409 });
  assert.throws(() => read(null), /Model settings unavailable/);
});

test('配置缺失、未知模型、非指定端点或异常凭据均不提交请求', async t => {
  for (const config of [
    () => ({}),
    ...['', '   ', 'invalid\r\n', 'a\tb', 'a\u0000b', 'a\u001fb', 'a\u007fb'].map(key =>
      () => ({ ...fixtureModel, key })),
    () => ({ ...fixtureModel, url: 'https://other.example.test' }),
    () => ({ ...fixtureModel, model: 'unsupported' }),
    () => readModel(settings, ':memory:', {})
  ]) {
    const { state, call, seed } = fixture(t, { config });
    const reply = await call({ body: await seed() });
    assert.equal(reply.statusCode, 200);
    assert.equal(reply.body.analysis.source, 'fallback');
    assert.equal(state.requests.length, 0);
  }
});

test('模型不可用、异常输出或超限时返回本地建议，不显示模型原文或错误，不自动重试', async t => {
  for (const send of [
    () => { throw new Error('synthetic-provider-error'); },
    () => new Response('synthetic-error', { status: 429 }),
    () => new Response(null, { status: 204 }),
    () => new Response('synthetic-invalid'),
    () => new Response(' '.repeat(32768) + JSON.stringify({ choices: [{ finish_reason: 'stop',
      message: { content: '{"choice":"entry"}' } }] })),
    () => provider('{"choice":"entry","extra":"synthetic-policy"}'),
    () => provider('{"choice":"access"}')
  ]) {
    const { state, call, seed, read } = fixture(t, { send });
    const body = await seed();
    const local = (await read()).analysis;
    const res = await call({ body });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { analysis: { ...local, source: 'fallback' } });
    assert.equal(state.requests.length, 1);
    assert.equal(state.events.length, 1);
  }
});
