import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';

const MINUTE = 60_000;
const MAX_LINE = 256;
const DENIED = new Set([401, 403, 405, 444]);

// Site totals per UTC minute. These thresholds are independent of limit_req.
export const DEFAULT_THRESHOLDS = Object.freeze({
  requests: 6000,
  rateLimited: 30,
  denied: 20,
  serverErrors: 5,
  bytes: 104857600,
});

function thresholds(overrides) {
  const result = { ...DEFAULT_THRESHOLDS };
  for (const [metric, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(result, metric) || !Number.isSafeInteger(value) || value < 1) {
      throw new RangeError('Invalid access log threshold');
    }
    result[metric] = value;
  }
  return result;
}

// citadel35: $time_iso8601 $request_method $status $body_bytes_sent
const LINE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d) [a-zA-Z0-9!#$%&'*+.^_`|~-]+ ([1-5]\d\d) (\d{1,19})\r?$/;

function parseLine(line) {
  const fields = LINE.exec(line);
  if (!fields) return 'malformed';
  const [, local, zone, status, size] = fields;
  // Date.parse alone normalizes invalid calendar dates and 24:00:00.
  const wall = Date.parse(local + 'Z');
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 19) !== local) {
    return 'malformed';
  }
  const bytes = BigInt(size);
  if (bytes > 9223372036854775807n) return 'malformed';
  const start = Math.floor(Date.parse(local + zone) / MINUTE) * MINUTE;
  return { start, status: Number(status), bytes };
}

// Keep only one bounded line fragment. Skip everything after an overflow until LF.
async function* records(input) {
  const pending = Buffer.alloc(MAX_LINE);
  let length = 0;
  let oversized = false;
  for await (const chunk of input) {
    const data = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    for (let pos = 0; pos < data.length;) {
      const lf = data.indexOf(10, pos);
      const end = lf < 0 ? data.length : lf;
      if (length + end - pos > MAX_LINE) oversized = true;
      if (!oversized) {
        pending.set(data.subarray(pos, end), length);
        length += end - pos;
      }
      if (lf < 0) break;
      const record = oversized ? 'oversized' : parseLine(pending.toString('latin1', 0, length));
      pending.fill(0, 0, length);
      length = 0;
      oversized = false;
      pos = lf + 1;
      yield record;
    }
  }
  if (length || oversized) yield 'incomplete';
}

function bucket(start) {
  return { start, requests: 0, rateLimited: 0, denied: 0, serverErrors: 0, bytes: 0n };
}

// Use a decimal string only when a JSON number would lose byte precision.
function exact(value) {
  return value > Number.MAX_SAFE_INTEGER ? String(value) : Number(value);
}

function summary({ start, bytes, ...counts }) {
  return { type: 'summary', minute: new Date(start).toISOString(), ...counts, bytes: exact(bytes) };
}

/**
 * Read byte or string chunks. A minute stays open through the following minute.
 * No wall-clock timer: crossing a threshold emits immediately, EOF closes both buckets.
 * Quality events are deltas. Never forward a raw line or method to consumers.
 */
export async function* monitorAccessLog(input, overrides = {}) {
  const limits = thresholds(overrides);
  let current, previous;
  let quality = {};
  let pendingIssues = 0;
  let batchSize = 1;
  for await (const record of records(input)) {
    const issue = typeof record === 'string' ? record :
      current && record.start < current.start - MINUTE ? 'late' : null;
    if (issue) {
      quality[issue] = (quality[issue] ?? 0) + 1;
      if (++pendingIssues === batchSize) {
        yield { type: 'quality', ...quality };
        quality = {};
        pendingIssues = 0;
        batchSize = 1000;
      }
      continue;
    }
    const { start, status, bytes } = record;
    if (!current || start > current.start) {
      if (pendingIssues) {
        yield { type: 'quality', ...quality };
        quality = {};
        pendingIssues = 0;
      }
      if (previous) yield summary(previous);
      previous = current;
      if (previous && start > previous.start + MINUTE) {
        yield summary(previous);
        previous = undefined;
      }
      current = bucket(start);
    }
    const target = start === current.start ? current : (previous ??= bucket(start));
    const before = target.bytes;
    target.bytes += bytes;
    target.requests++;
    let category;
    if (status === 429) category = 'rateLimited';
    else if (DENIED.has(status)) category = 'denied';
    else if (status >= 500) category = 'serverErrors';
    if (category) target[category]++;

    const hits = [];
    if (target.requests === limits.requests) hits.push('requests');
    if (category && target[category] === limits[category]) hits.push(category);
    if (before < limits.bytes && target.bytes >= limits.bytes) hits.push('bytes');
    for (const metric of hits) {
      yield { type: 'alert', minute: new Date(start).toISOString(), metric,
        value: exact(target[metric]), threshold: limits[metric] };
    }
  }
  if (pendingIssues) yield { type: 'quality', ...quality };
  if (previous) yield summary(previous);
  if (current) yield summary(current);
}

// Let pipeline propagate downstream backpressure and errors to the log reader.
export function writeAccessLog(input, output, overrides = {}) {
  return pipeline(input, async function* (source) {
    for await (const event of monitorAccessLog(source, overrides)) {
      yield JSON.stringify(event) + '\n';
    }
  }, output);
}

const flags = {
  requests: 'requests', 'rate-limited': 'rateLimited', denied: 'denied',
  'server-errors': 'serverErrors', bytes: 'bytes',
};
const help = [
  'node access-log.mjs [options] < citadel-35-access.log',
  'Read newline-terminated citadel35 records from stdin. Write JSONL to stdout.',
  'Alert thresholds per UTC minute (positive integers, defaults shown):',
  ...Object.entries(flags).map(([flag, metric]) => '  --' + flag + ' ' + DEFAULT_THRESHOLDS[metric]),
  'Denied statuses: 401, 403, 405, 444. Rate-limited: 429. Server errors: 500-599.',
].join('\n') + '\n';

if (import.meta.main) {
  let limits;
  try {
    const options = Object.fromEntries(Object.keys(flags).map(flag => [flag, { type: 'string' }]));
    const { values } = parseArgs({ options: { ...options, help: { type: 'boolean', short: 'h' } } });
    if (values.help) {
      process.stdout.write(help);
    } else {
      const overrides = {};
      for (const [flag, value] of Object.entries(values)) {
        if (!/^[1-9]\d*$/.test(value)) throw new RangeError();
        overrides[flags[flag]] = Number(value);
      }
      limits = thresholds(overrides);
    }
  } catch {
    process.stderr.write('Invalid arguments. Run node access-log.mjs --help.\n');
    process.exitCode = 2;
  }
  if (limits) {
    try {
      await writeAccessLog(process.stdin, process.stdout, limits);
    } catch {
      process.stderr.write('Access log stream failed.\n');
      process.exitCode = 1;
    }
  }
}
