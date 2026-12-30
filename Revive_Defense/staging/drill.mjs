// Only executed by run.mjs in its freshly verified, disposable test tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { workspace } from './Citadel_Workbench/live/server.mjs';
import { protect } from './Revive_Defense/defend.mjs';

const host = '127.0.0.1';
const prefix = '/api/revive/';
const portUrl = port => 'http://' + host + ':' + port;
const childPath = new URL('./Revive_Defense/standalone/agent-process.mjs', import.meta.url);
const request = (base, path, options = {}) =>
  fetch(base + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });

function client(base) {
  let cookie = '';
  return async (action, body, expected = 200) => {
    const headers = { cookie };
    if (body) Object.assign(headers, { origin: base, 'content-type': 'application/json' });
    const res = await request(base, prefix + action, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body)
    });
    assert.equal(res.status, expected);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    if (action === 'session') assert.equal(res.headers.get('x-revive-defense'), '1');
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return res.json();
  };
}

// Inject the fault at the shop's response boundary. Count deliveries even
// when a second attempt would have been rejected by the product version check.
function pairShop(server) {
  const secret = randomBytes(32).toString('base64url');
  const cookieName = 'revive_lab_' + randomBytes(8).toString('hex');
  const counters = { deliveries: 0, committed: 0 };
  const [handler] = server.listeners('request');
  server.off('request', handler);
  server.on('request', (req, res) => {
    if (req.headers['x-revive-link'] !== secret) return res.writeHead(403).end();
    delete req.headers['x-revive-link'];
    if (req.method === 'POST' && req.url === prefix + 'order') {
      counters.deliveries++;
      // server.mjs calls send() only after its business transaction commits.
      res.writeHead = status => {
        if (status === 200) counters.committed++;
        res.destroy();
        return res;
      };
    }
    handler(req, res).catch(() => res.destroy());
  });
  return { secret, cookieName, counters };
}

async function phase(files, split, exercise) {
  const app = workspace({ filename: files.shop, ai: {}, interval: 0 });
  const { server } = app;
  const pair = split ? pairShop(server) : null;
  if (!split) protect(app, { historyFile: files.events });
  let child, exited;
  async function closeShop() {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  try {
    server.listen(0, host);
    await once(server, 'listening');
    const { address, port } = server.address();
    assert.equal(address, host);
    let base = portUrl(port);
    if (split) {
      const direct = await request(base, prefix + 'session');
      assert.equal(direct.status, 403);
      assert.equal(await direct.text(), '');
      child = fork(childPath, [], {
        execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}
      });
      exited = once(child, 'exit');
      assert.notEqual(child.pid, process.pid);
      const ready = once(child, 'message', { signal: AbortSignal.timeout(10000) });
      child.send({ pair: { port, secret: pair.secret, cookieName: pair.cookieName },
        options: { historyFile: files.events } });
      const [{ url }] = await ready;
      assert.equal(url, portUrl(Number(new URL(url).port)));
      assert.notEqual(url, base);
      base = url;
    }
    await exercise({ base, key: app.auth.setupKey, counters: pair?.counters,
      async disconnectStore() {
        // Same one-way notification as lab.mjs. Never reconnect to a released port.
        child.send({ command: 'offline' });
        const ack = once(child, 'message', { signal: AbortSignal.timeout(4000) });
        child.send({ command: 'status', id: 1 });
        const [reply] = await ack;
        assert.equal(reply.result.totals.blocked, 1);
        await closeShop();
      }
    });
  } finally {
    // No overlap between owners of either SQLite file, even across rollback.
    try {
      if (child) {
        if (child.connected) child.disconnect();
        const timer = setTimeout(() => child.kill(), 5000).unref();
        try { assert.deepEqual(await exited, [0, null]); }
        finally { clearTimeout(timer); }
      }
    } finally { await closeShop(); }
  }
}

async function snapshot(base, owner, buyer, guest) {
  const assets = [];
  for (const path of ['/revive', '/revive/app.js', '/revive/app.css']) {
    const res = await request(base, path);
    assert.equal(res.status, 200);
    assets.push([res.headers.get('content-type'), res.headers.get('content-security-policy'),
      Buffer.from(await res.arrayBuffer())]);
  }
  await guest('defense', undefined, 401);
  await buyer('defense', undefined, 403);
  // A restarted gateway has its own uptime and request window. Compare the
  // persisted history across processes, not their wall clocks or live counters.
  const { now, pulse, ...history } = await owner('defense?hours=24');
  if (pulse !== undefined) {
    assert.equal(pulse.buckets.length, 6);
    assert.ok(pulse.buckets.at(-1).received >= 1);
    assert.ok(pulse.active >= 1);
  }
  assert.equal(history.truncated, false);
  assert.equal(history.total, history.latest.length);
  const views = {};
  for (const [role, call] of Object.entries({ owner, buyer, guest })) {
    views[role] = { session: await call('session'), shop: await call('shop') };
  }
  return { assets, history, views };
}

test('旧版、双进程和回退版共用一次性虚构数据，丢失下单响应后不重试', async () => {
  const dir = mkdtempSync(join(import.meta.dirname, 'fixture-'));
  const files = { shop: join(dir, 'shop.sqlite'), events: join(dir, 'events.sqlite') };
  const merchant = { name: '演练店主', password: randomUUID() };
  const member = { name: '演练顾客', password: randomUUID() };
  async function users(base, key) {
    const owner = client(base), buyer = client(base), guest = client(base);
    await owner(key ? 'setup' : 'login', key ? { ...merchant, key } : merchant);
    await buyer(key ? 'register' : 'login', member);
    return { owner, buyer, guest };
  }
  let initial, final;
  console.log('stage=baseline');
  await phase(files, false, async ({ base, key }) => {
    const { owner, buyer, guest } = await users(base, key);
    await owner('product', { name: '演练围巾', stock: 3, cents: 12900, active: true });
    const [item] = (await buyer('shop')).products;
    await buyer('favorite', { id: item.id, saved: true });
    await guest('state?hours=12', undefined, 400);
    initial = await snapshot(base, owner, buyer, guest);
    assert.equal(initial.history.total, 1);
    assert.equal(initial.history.latest[0].status, 400);
  });

  console.log('stage=compare');
  await phase(files, true, async ({ base, counters, disconnectStore }) => {
    const { owner, buyer, guest } = await users(base);
    assert.deepEqual(await snapshot(base, owner, buyer, guest), initial);
    console.log('stage=write');
    const [{ id, version }] = (await buyer('shop')).products;
    const unavailable = { error: '服务暂时不可用，请稍后再试。' };
    assert.deepEqual(await buyer('order', { id, version }, 503), unavailable);
    const mine = await buyer('shop');
    assert.equal(mine.orders.length, 1);
    assert.equal(mine.orders[0].cents, 12900);
    assert.equal(mine.products[0].stock, 2);
    assert.equal(mine.products[0].version, version + 1);
    assert.deepEqual(mine.favorites, [id]);
    await owner('product', { ...mine.products[0], cents: 16900 });
    const report = await owner('report?hours=24');
    assert.equal(report.traffic.filter(r => r.endpoint === 'order').length, 1);
    await guest('shop?view=invalid', undefined, 400);
    final = await snapshot(base, owner, buyer, guest);
    const buyerShop = final.views.buyer.shop;
    assert.equal(buyerShop.orders[0].cents, 12900);
    assert.equal(buyerShop.products[0].cents, 16900);
    assert.equal(buyerShop.products[0].stock, 2);
    assert.deepEqual(final.history.latest.slice(1), initial.history.latest);
    assert.equal(final.history.total, 2);
    assert.equal(final.history.counts.request, 2);
    assert.deepEqual(counters, { deliveries: 1, committed: 1 });
    if (process.platform === 'linux') {
      for (const name of readdirSync(dir)) {
        const stat = statSync(join(dir, name));
        assert.equal(stat.uid, process.getuid());
        assert.equal(stat.mode & 0o077, 0);
      }
    }
    console.log('stage=offline');
    await disconnectStore();
    for (const path of ['session', 'shop', 'defense'])
      assert.deepEqual(await owner(path, undefined, 503), unavailable);
  });

  console.log('stage=rollback');
  await phase(files, false, async ({ base }) => {
    const { owner, buyer, guest } = await users(base);
    assert.deepEqual(await snapshot(base, owner, buyer, guest), final);
    const report = await owner('report?hours=24');
    assert.equal(report.traffic.filter(r => r.endpoint === 'order').length, 1);
    await guest('state?hours=12', undefined, 400);
    const history = await owner('defense?hours=6');
    assert.equal(history.total, 3);
    assert.deepEqual(history.latest.slice(1), final.history.latest);
  });
});
