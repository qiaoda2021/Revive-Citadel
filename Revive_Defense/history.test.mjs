import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createPolicy } from './policy.mjs';
import { createHistory, sanitize } from './history.mjs';

const HOUR = 3_600_000;
const block = (at, fields) => ({ at, kind: 'rate', group: 'account', status: 429, version: 1, ...fields });

function temporaryHistory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'revive-history-'));
  const file = join(dir, 'history.sqlite');
  let current;
  t.after(() => {
    try { current?.close(); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  });
  function open() {
    current?.close();
    current = createHistory(file);
    return current;
  }
  return { file, open };
}

test('仅接收策略和防御层实际拦截的类型、分组和状态组合', () => {
  const at = Date.now();
  for (const [kind, group, status] of [
    ['busy', 'account', 503], ['capacity', 'asset', 503], ['concurrency', 'dashboard', 429],
    ['cooldown', 'write', 429], ['rate', 'review', 429], ['egress', 'read', 502],
    ...[400, 403, 404, 405, 411, 413, 414, 415, 417].map(code => ['request', 'invalid', code]),
  ]) {
    const expected = block(at, { kind, group, status });
    assert.deepEqual(sanitize({ ...expected, source: 'revive-defense', ip: 'private', id: 85 }), expected);
  }
  for (const value of [undefined, null, [], 'rate', 1, {}, Object.create(block(at))]) {
    assert.equal(sanitize(value), null);
  }
  for (const fields of [
    { source: 'other-service' }, { kind: 'cooldown-start' }, { kind: 'approved' },
    { kind: 'server-errors' }, { kind: 'expired' },
    { kind: 'manual-rollback' }, { kind: 'health-rollback' }, { kind: 'upstream' }, { kind: '__proto__' },
    { kind: 'egress', status: 502 }, { kind: 'request', group: 'invalid', status: 401 },
    { kind: 'request', group: 'read', status: 404 }, { kind: 'busy' }, { group: 'system' },
    { group: 'account\n' }, { group: ['asset'] }, { status: 503 }, { status: '429' },
    { at: '1' }, { at: -1 }, { at: NaN }, { at: Infinity }, { at: 0.5 },
    { version: 0 }, { version: '1' }, { version: 2 ** 53 },
  ]) assert.equal(sanitize(block(at, fields)), null);
});

test('对接实时策略，忽略上游失败、冷却开始、重复告警和审批', t => {
  const history = createHistory();
  t.after(history.close);
  const { admit, control } = createPolicy({ onEvent: history.record, now: () => 0 });
  control.approve(control.prepare());
  for (let i = 0; i < 5; i++) admit('private', 'invalid').finish(404, 'request');
  assert.equal(admit('private', 'invalid').status, 429);
  for (let i = 0; i < 3; i++) admit('private', 'read').finish(502, 'egress');
  for (let i = 0; i < 3; i++) admit('private', 'write').finish(503);
  const snapshot = control.snapshot();
  assert.ok(snapshot.events.some(item => item.kind === 'server-errors'));
  assert.equal(snapshot.totals.sinkErrors, 0);
  const result = history.read(6);
  assert.equal(result.total, snapshot.totals.blocked);
  assert.deepEqual(result.counts, {
    rate: 0, busy: 0, capacity: 0, concurrency: 0, cooldown: 1, request: 5, egress: 3,
  });
  assert.equal(result.latest.length, 9);
  assert.equal(result.truncated, false);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('6/24 小时含边界，排除未来，保持乱序和同毫秒的独立记录', t => {
  const history = createHistory();
  t.after(history.close);
  const now = Date.now() - 1000;
  for (const hours of [0, 1, 12, 48, '6', '24', null, undefined]) {
    assert.throws(() => history.read(hours), RangeError);
  }
  assert.throws(() => history.read(6, NaN), RangeError);
  assert.equal(history.record(block(Date.now() + HOUR)), false);
  assert.equal(history.record(block(now, { kind: 'server-errors' })), false);
  for (const at of [now, now - 24 * HOUR - 1, now - 6 * HOUR, now, now - 24 * HOUR,
    now - 6 * HOUR - 1, now + 1]) {
    history.record(block(at));
  }
  const short = history.read(6, now);
  assert.deepEqual(short.latest.map(row => row.id), [4, 1, 3]);
  assert.equal(short.total, 3);
  assert.equal(history.read(24, now).total, 5);
  assert.equal(history.read(24, now + 1).total, 5);
  assert.equal(history.read(24, now + 25 * HOUR).total, 0);
});

test('定时成批入库，关闭时刷盘，重启不重置自增编号，不写入来源信息', async t => {
  const { file, open } = temporaryHistory(t);
  const history = open();
  const now = Date.now();
  const event = block(now, { cookie: 'never-store', ip: 'never-store', id: 2748 });
  assert.ok(history.record(event));
  event.group = 'never-store';
  await delay(300);
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(reader.prepare('SELECT count(*) AS n FROM blocks').get().n, 1);
  } finally {
    reader.close();
  }
  history.record(block(now));
  history.close();
  assert.equal(history.record(block(now)), false);
  assert.ok(!readFileSync(file).includes('never-store'));
  const reopened = open();
  reopened.record(block(now));
  assert.deepEqual(reopened.read(24).latest, [3, 2, 1].map(id => ({ id, ...block(now) })));
});

test('截断标志只在当前窗口确有损失时显示，保留最新 50000 条，展示最新 100 条', t => {
  const { open } = temporaryHistory(t);
  const history = open();
  const now = Date.now();
  for (let i = 0; i < 50_000; i++) history.record(block(now));
  const full = history.read(24);
  assert.equal(full.total, 50_000);
  assert.equal(full.truncated, false);
  assert.equal(full.latest.length, 100);
  assert.deepEqual(full.latest.map(row => row.id), Array.from({ length: 100 }, (_, i) => 50_000 - i));
  history.record(block(now - 7 * HOUR, { kind: 'busy', status: 503 }));
  history.close();
  const reopened = open();
  assert.equal(reopened.read(6).truncated, false);
  assert.equal(reopened.read(24).truncated, true);
  assert.equal(reopened.read(24).counts.busy, 0);
  reopened.record(block(now));
  const latest = reopened.read(6);
  assert.equal(latest.total, 50_000);
  assert.equal(latest.truncated, true);
  assert.equal(latest.latest[0].id, 50_002);
  assert.equal(reopened.read(24, now + 24 * HOUR + 1).truncated, false);
});

test('数据库写锁不阻断防御，恢复后保留已排队的事件并标记超限丢失', t => {
  const { file, open } = temporaryHistory(t);
  const history = open();
  const other = new DatabaseSync(file);
  try {
    other.exec('BEGIN IMMEDIATE');
    const { admit, control } = createPolicy({ onEvent: history.record, now: () => 0 });
    for (let i = 0; i < 300; i++) admit('peer', 'invalid').finish?.(404, 'request');
    const { totals } = control.snapshot();
    assert.equal(totals.blocked, 300);
    assert.equal(totals.sinkErrors + totals.sinkDropped, 0);
    assert.throws(() => history.read(6));
  } finally {
    other.close();
  }
  const result = history.read(6);
  assert.equal(result.total, 256);
  assert.equal(result.truncated, true);
});

test('重启清理过期记录，私有库中意外出现的非白名单字段值不能返回给工作台', t => {
  const { file, open } = temporaryHistory(t);
  const history = open();
  history.record(block(Date.now()));
  history.close();
  const db = new DatabaseSync(file);
  try {
    db.prepare('UPDATE blocks SET category=?').run('sensitive');
    db.prepare(`INSERT INTO blocks(at,kind,category,status,version)
      VALUES(?,'rate','account',429,1)`).run(Date.now() - 25 * HOUR);
  } finally {
    db.close();
  }
  const reopened = open();
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(reader.prepare('SELECT count(*) AS n FROM blocks').get().n, 1);
  } finally {
    reader.close();
  }
  assert.throws(() => reopened.read(24), /^Error: Invalid history row$/);
});
