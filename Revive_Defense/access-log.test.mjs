import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DEFAULT_THRESHOLDS, monitorAccessLog, writeAccessLog } from './access-log.mjs';

const cli = fileURLToPath(new URL('./access-log.mjs', import.meta.url));
const minute = '2026-12-25T16:10:00.000Z';
const line = (status = 200, bytes = 10, time = '2026-12-26T00:10:01+08:00', method = 'GET') =>
  `${time} ${method} ${status} ${bytes}\n`;
const read = (input, overrides) => Array.fromAsync(monitorAccessLog(input, overrides));

function count(events, field) {
  return events.filter(e => e.type === 'quality').reduce((n, e) => n + (e[field] ?? 0), 0);
}

test('counts 429, denied and server errors separately, with exact body bytes', async () => {
  const statuses = [101, 204, 308, 400, 401, 403, 404, 405, 429, 444, 499, 500, 502, 599];
  const input = statuses.map(status => line(status, status, undefined, 'PRIVATE-METHOD')).join('');
  const bytes = statuses.reduce((sum, n) => sum + n);
  assert.deepEqual(await read([input]), [
    { type: 'summary', minute, requests: statuses.length, rateLimited: 1, denied: 4, serverErrors: 3, bytes },
  ]);
  assert.deepEqual(await read([]), []);
});

test('recognizes LF, CRLF and single-byte chunks and merges offsets into a UTC minute', async () => {
  const text = line(429, 1).replace('\n', '\r\n') + line(204, 0, '2026-12-25T10:40:59-05:30', 'HEAD')
    + line(405, 3, '2026-12-25T16:10:00Z', 'POST');
  const chunks = Array.from(Buffer.from(text), byte => Uint8Array.of(byte));
  assert.deepEqual(await read(chunks), [
    { type: 'summary', minute, requests: 3, rateLimited: 1, denied: 1, serverErrors: 0, bytes: 4 },
  ]);
});

test('alerts immediately on crossing, only once per metric per minute', async () => {
  let advanced = false;
  async function* input() {
    yield line(500, 15);
    advanced = true;
    yield line(500, 25) + line(429) + line(429) + line(405) + line(405);
    yield line(500, 0, '2026-12-25T16:11:01Z');
  }
  const alerts = monitorAccessLog(input(), { requests: 1, rateLimited: 1, denied: 1, serverErrors: 1, bytes: 14 });
  assert.deepEqual((await alerts.next()).value, { type: 'alert', minute, metric: 'requests', value: 1, threshold: 1 });
  assert.equal(advanced, false);
  const rest = await Array.fromAsync(alerts);
  assert.deepEqual(rest.filter(e => e.type === 'alert').map(e => e.metric),
    ['serverErrors', 'bytes', 'rateLimited', 'denied', 'requests', 'serverErrors']);
  assert.deepEqual(rest[1], { type: 'alert', minute, metric: 'bytes', value: 15, threshold: 14 });
  assert.equal(rest.at(-2).requests, 6);
  assert.equal(rest.at(-1).requests, 1);
});

test('retains only the newest minute and its predecessor, drops older records and skips gaps', async () => {
  const at = m => line(200, 10, `2026-12-25T16:${m}:00Z`);
  const events = await read(['11', '10', '11', '12', '10', '11', '59'].map(at));
  assert.deepEqual(events.filter(e => e.type === 'summary').map(e => [e.minute.slice(14, 16), e.requests]),
    [['10', 1], ['11', 3], ['12', 1], ['59', 1]]);
  assert.equal(count(events, 'late'), 1);
});

test('rejects malformed and private data, counts an unterminated tail without publishing it', async () => {
  const invalid = [
    '192.0.2.1 GET /secret?session=private 200 10\n', '\n', line(600), line('000'),
    line(200, -3), line(200, '1e4'), line(200, '9223372036854775808'),
    line(200, 10, '2026-02-29T20:10:00Z'), line(200, 10, '2026-01-01T24:00:00Z'),
    line(200, 10, '2026-01-01T01:00:00+24:00'), line(200, 10, undefined, 'GET/private'),
    Buffer.from(line().replace('GET', 'GÅT'), 'latin1'),
  ];
  const events = await read([...invalid, line(200, 0, '2024-02-29T00:00:00Z'), line(500).trimEnd()]);
  assert.equal(count(events, 'malformed'), invalid.length);
  assert.equal(count(events, 'incomplete'), 1);
  assert.deepEqual(events.filter(e => e.type === 'summary').map(e => e.requests), [1]);
  assert.doesNotMatch(JSON.stringify(events), /192\.0\.2\.1|secret|private|GET/);
});

test('skips a long record through its own LF and recovers the next complete record', async () => {
  const chunk = Buffer.alloc(8192, 97);
  const events = await read([...Array(1024).fill(chunk), line(500), line(200), chunk]);
  assert.equal(count(events, 'oversized'), 1);
  assert.equal(count(events, 'incomplete'), 1);
  assert.deepEqual(events.at(-1), { type: 'summary', minute, requests: 1, rateLimited: 0,
    denied: 0, serverErrors: 0, bytes: 10 });
});

test('bounds quality event volume and preserves counts on a stream of bad lines', async () => {
  const events = await read(['bad\n'.repeat(2345)]);
  assert.equal(events.length, 4);
  assert.equal(count(events, 'malformed'), 2345);
});

test('serializes large byte sums exactly and emits an alert at the default 429 limit', async () => {
  const events = await read([line(200, '9007199254740991'), line(429, 1).repeat(DEFAULT_THRESHOLDS.rateLimited)]);
  assert.equal(events[0].metric, 'bytes');
  assert.equal(events[1].metric, 'rateLimited');
  assert.equal(events[1].threshold, DEFAULT_THRESHOLDS.rateLimited);
  assert.equal(events[2].bytes, String(9007199254740991n + BigInt(DEFAULT_THRESHOLDS.rateLimited)));
  assert.doesNotThrow(() => JSON.stringify(events));
});

test('stalls input under output backpressure and resumes with ordered JSONL', async () => {
  let consumed = 0;
  function* input() {
    for (let i = 0; i < 150; i++) {
      consumed++;
      yield line(200, i, new Date(i * 60000).toISOString().replace('.000Z', 'Z'));
    }
  }
  let release, started;
  const blocked = new Promise(resolve => { started = resolve; });
  const rows = [];
  const output = new Writable({
    highWaterMark: 1,
    write(chunk, encoding, callback) {
      rows.push(JSON.parse(chunk));
      if (rows.length === 1) {
        release = callback;
        started();
      } else callback();
    },
  });
  const done = writeAccessLog(Readable.from(input(), { highWaterMark: 1 }), output);
  await blocked;
  await setImmediate();
  assert.ok(consumed < 10);
  assert.equal(output.writableLength, Buffer.byteLength(JSON.stringify(rows[0]) + '\n'));
  release();
  await done;
  assert.deepEqual(rows.map(e => e.bytes), Array.from({ length: 150 }, (_, i) => i));
});

test('propagates failures and rejects unknown or unsafe thresholds', async () => {
  const sink = new Writable({ write(chunk, encoding, callback) { callback(new Error('sink failed')); } });
  await assert.rejects(writeAccessLog(Readable.from([line()]), sink), /sink failed/);
  for (const bad of [{ invalid: 1 }, { denied: 0 }, { requests: 2.5 }, { bytes: 2 ** 53 }]) {
    await assert.rejects(read([], bad), RangeError);
  }
});

test('CLI accepts piped input, prints JSONL only, and refuses invalid arguments', () => {
  const run = args => spawnSync(process.execPath, [cli, ...args], { input: line(429), encoding: 'utf8' });
  const result = run(['--rate-limited', '1']);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(result.stdout.trim().split('\n').map(row => JSON.parse(row).type), ['alert', 'summary']);
  assert.match(run(['--help']).stdout, /--server-errors/);
  for (const args of [['--requests', '0'], ['--bytes', '1e5'], ['private-path']]) {
    const bad = run(args);
    assert.equal(bad.status, 2);
    assert.equal(bad.stdout, '');
    assert.doesNotMatch(bad.stderr, /private-path/);
  }
});
