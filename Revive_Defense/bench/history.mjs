// Local synthetic SQLite benchmark; no production data or network access.
// node Revive_Defense/bench/history.mjs [path/to/baseline/history.mjs]
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createHistory } from '../history.mjs';

const baseline = process.argv[2] ?
  (await import(pathToFileURL(resolve(process.argv[2])))).createHistory : undefined;
const HOUR = 3_600_000, ROWS = 50_000, POLLS = 300;
const templates = [
  ['rate', 'read', 429], ['busy', 'review', 503], ['capacity', 'read', 503],
  ['concurrency', 'write', 429], ['cooldown', 'account', 429],
  ['request', 'invalid', 404], ['egress', 'read', 502]
];
const zero = Date.now() - HOUR;
function event(at, i) {
  const [kind, group, status] = templates[i % templates.length];
  return { at, kind, group, status, version: 1 };
}

function run(open, active, reference) {
  const history = open(), samples = [], output = [];
  try {
    // 50k records covering 20 hours, all younger than 24 h during the run.
    const begin = performance.now();
    for (let i = 0; i < ROWS; ++i)
      assert.ok(history.record(event(zero - Math.floor((ROWS - i) * 20 * HOUR / ROWS), i)));
    assert.equal(history.read(24, zero).total, ROWS);
    const loadMs = performance.now() - begin;
    for (let i = 0; i < 20; ++i) history.read(i % 2 ? 6 : 24, zero);
    for (let i = 1; i <= POLLS; ++i) {
      const now = zero + 5000 * i;
      const start = performance.now();
      if (active) assert.ok(history.record(event(now, i)));
      const result = history.read(i % 2 ? 6 : 24, now);
      samples.push(performance.now() - start);
      if (reference) assert.deepEqual(result, reference[i - 1]);
      else output.push(result);
      assert.equal(result.latest.length, 100);
      if (!(i % 2)) assert.equal(result.total, ROWS);
    }
    const byWindow = parity => {
      const values = samples.filter((_, i) => i % 2 === parity).sort((a, b) => a - b);
      const pick = p => Number(values[Math.ceil(p * values.length) - 1].toFixed(4));
      return { p50Ms: pick(.50), p95Ms: pick(.95) };
    };
    return { output, stats: { loadMs: +loadMs.toFixed(2), h6: byWindow(0), h24: byWindow(1) } };
  } finally { history.close(); }
}

// Stress eviction separately so polling improvements do not mask writer costs.
function replaceFull(open, tied) {
  const history = open();
  try {
    const row = i => event(tied ? zero : zero - ROWS * 2 + i, i);
    for (let i = 0; i < ROWS; i++) history.record(row(i));
    assert.equal(history.read(24, zero).total, ROWS);
    const begin = performance.now();
    for (let i = ROWS; i < ROWS * 2; i++) assert.ok(history.record(row(i)));
    const output = history.read(24, zero);
    const elapsedMs = +(performance.now() - begin).toFixed(2);
    assert.equal(output.total, ROWS);
    assert.equal(output.latest[0].id, 2 * ROWS);
    assert.ok(output.truncated);
    return { elapsedMs, output };
  } finally { history.close(); }
}

console.log(JSON.stringify({ node: process.version, sqlite: process.versions.sqlite, storage: ':memory:',
  records: ROWS, polls: POLLS, simulatedIntervalMs: 5000, alternatingHours: [6, 24] }));
for (const mode of ['read', 'record+read']) {
  const active = mode === 'record+read';
  const prior = baseline && run(baseline, active);
  const next = run(createHistory, active, prior?.output);
  console.log(JSON.stringify({ mode, baseline: prior?.stats, current: next.stats,
    identicalResults: prior ? POLLS : undefined }));
}
for (const tied of [false, true]) {
  const prior = baseline && replaceFull(baseline, tied);
  const next = replaceFull(createHistory, tied);
  if (prior) assert.deepEqual(next.output, prior.output);
  console.log(JSON.stringify({ mode: tied ? 'replace-same-timestamp' : 'replace-ordered',
    baselineMs: prior?.elapsedMs, currentMs: next.elapsedMs }));
}
