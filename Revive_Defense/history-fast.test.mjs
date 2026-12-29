import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHistory, sanitize } from './history.mjs';

const HOUR = 3_600_000;
const rate = at => ({ at, kind: 'rate', group: 'read', status: 429, version: 1 });
const timeout = at => ({ at, kind: 'request', group: 'invalid', status: 408, version: 1 });

test('超时只允许以入口校验拒绝记账，剔除非公开数据', () => {
  const valid = timeout(Date.now());
  assert.deepEqual(sanitize({ ...valid, headers: 'private' }), valid);
  assert.equal(sanitize({ ...valid, group: 'write' }), null);
  assert.equal(sanitize({ ...valid, kind: 'busy' }), null);
});

test('两种滚动时段逐次与原始记录对账：含两端、排除未来、乱序补写、时钟回退和清理', t => {
  const h = createHistory();
  t.after(h.close);
  let rows = [], seq = 0;
  const zero = Date.now() - HOUR;
  function append(event) {
    assert.ok(h.record(event));
    rows.push({ id: ++seq, ...event });
  }
  function check(now, flush = false) {
    if (flush) rows = rows.filter(r => r.at >= now - 24 * HOUR);
    for (const hours of [6, 24]) {
      const expected = rows.filter(r => r.at >= now - hours * HOUR && r.at <= now)
        .sort((a, b) => b.at - a.at || b.id - a.id);
      const feed = h.read(hours, now);
      assert.equal(feed.total, expected.length);
      assert.deepEqual(feed.latest, expected.slice(0, 100));
      for (const [kind, count] of Object.entries(feed.counts))
        assert.equal(count, expected.filter(row => row.kind === kind).length);
      assert.equal(feed.truncated, false);
      // Consumers cannot mutate the counters or rows of the next result.
      feed.counts.rate = -1;
      if (feed.latest.length) feed.latest[0].status = 200;
    }
  }
  for (const age of [0, 6, 24])
    for (const delta of [-1, 0, 1, 10]) append(rate(zero - age * HOUR + delta));
  check(zero, true);
  check(zero);
  check(zero + 1);
  append(timeout(zero - 6 * HOUR + 1));
  append(timeout(zero + 10));
  append(timeout(zero - 24 * HOUR + 2));
  check(zero + 2, true);
  check(zero + 10);
  check(zero - 1);
  check(zero + 26 * HOUR);
  check(zero);
});

test('高水位持续写入：乱序、同毫秒淘汰、整批淘汰和大规模过期后再入库', t => {
  const h = createHistory();
  t.after(h.close);
  const at = Date.now() - 1000;
  for (let i = 0; i < 50_000; ++i) h.record(rate(at));
  for (const hours of [6, 24]) assert.equal(h.read(hours, at).total, 50_000);
  h.record(timeout(at - 7 * HOUR));
  assert.equal(h.read(24, at).counts.request, 0);
  assert.equal(h.read(6, at).truncated, false);
  h.record(timeout(at));
  for (const hours of [6, 24]) {
    const result = h.read(hours, at + 1);
    assert.equal(result.total, 50_000);
    assert.equal(result.counts.rate, 49_999);
    assert.equal(result.counts.request, 1);
    assert.equal(result.latest[0].id, 50_002);
    assert.equal(result.truncated, true);
  }
  for (let i = 0; i < 256; ++i) h.record(timeout(at));
  assert.equal(h.read(6, at + 2).counts.request, 257);
  assert.equal(h.read(24, at + 2).total, 50_000);
  h.record(rate(at + 100));
  const refreshed = h.read(24, at + 24 * HOUR + 1);
  assert.equal(refreshed.total, 1);
  assert.equal(refreshed.truncated, false);
  assert.equal(h.read(6, at + 100).total, 1);
});

test('第二个连接提交后重新计数，异常行和写入失败不得被上次成功读取掩盖', t => {
  const dir = mkdtempSync(join(tmpdir(), 'revive-history-roll-'));
  const file = join(dir, 'records.sqlite');
  const h = createHistory(file);
  const other = new DatabaseSync(file);
  t.after(() => {
    other.close();
    h.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const at = Date.now() - 1000;
  h.record(rate(at));
  for (const hours of [6, 24]) assert.equal(h.read(hours, at).counts.rate, 1);
  other.exec("UPDATE blocks SET kind='request', category='invalid', status=408");
  for (const hours of [6, 24]) {
    const feed = h.read(hours, at + 1);
    assert.equal(feed.counts.request, 1);
    assert.equal(feed.counts.rate, 0);
  }
  other.exec("UPDATE blocks SET category='private'");
  assert.throws(() => h.read(24, at + 1), /Invalid history row/);
  other.exec("UPDATE blocks SET category='invalid'");
  assert.equal(h.read(24, at + 1).total, 1);
  other.exec('BEGIN IMMEDIATE');
  try {
    h.record(rate(at));
    assert.throws(() => h.read(24, at + 1));
  } finally { other.exec('ROLLBACK'); }
  assert.equal(h.read(24, at + 1).total, 2);
  h.close();
  assert.throws(() => h.read(24, at + 1));
});
