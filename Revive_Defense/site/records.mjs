// Per-process decisions only. Never store arbitrary request targets, headers,
// client identifiers or response bodies, even for requests we turn away.
const capacity = 50_000;
const hour = 3_600_000;

export function records(kind = 'static') {
  const dynamic = kind === 'node';
  const startedAt = Date.now();
  const entries = new Array(capacity);
  let sequence = 0, lostAt = -1;
  function add(kind, reason, status, path, method = null) {
    const index = sequence % capacity;
    const old = entries[index];
    if (old) lostAt = Math.max(lostAt, old.at);
    entries[index] = { id: ++sequence, at: Date.now(), kind, reason, status, path, method };
  }
  function read(hours) {
    const now = Date.now(), start = now - hours * hour;
    const counts = { passed: 0, request: 0, integrity: 0, limited: 0, failure: 0 };
    if (dynamic) counts.business = 0;
    let uncertain = 0;
    const latest = [], lastResult = new Map();
    for (let i = sequence - 1; i >= Math.max(sequence - capacity, 0); i--) {
      const item = entries[i % capacity];
      if (item.at < start || item.at > now) continue;
      counts[item.kind]++;
      if (dynamic) {
        if (item.reason === 'uncertain' || (item.kind === 'integrity' && item.method !== 'GET')) uncertain++;
        if (item.kind !== 'passed' && latest.length < 100) latest.push(item);
        continue;
      }
      if (latest.length === 100) continue;
      // Look at the most recent completed upstream check of this exact file.
      // Requests rejected before the origin give no evidence of recovery.
      if (item.kind === 'passed' || item.kind === 'failure' || item.kind === 'integrity') {
        if (!lastResult.has(item.path)) lastResult.set(item.path, item.kind);
        if (item.kind !== 'passed') latest.push({...item, verifiedLater:lastResult.get(item.path) === 'passed'});
      } else {
        latest.push(item);
      }
    }
    return { startedAt, now, hours, truncated: lostAt >= start, counts, latest, uncertain };
  }
  return { add, read };
}
