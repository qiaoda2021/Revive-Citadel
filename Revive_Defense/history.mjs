import { DatabaseSync } from 'node:sqlite';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const MAX_ROWS = 50_000, BATCH = 256;
const kinds = ['rate', 'busy', 'capacity', 'concurrency', 'cooldown', 'request', 'egress'];
const groups = ['asset', 'read', 'dashboard', 'write', 'account', 'review', 'invalid'];
const rejected = [400, 403, 404, 405, 408, 411, 413, 414, 415, 417];
const fields = ['at', 'kind', 'group', 'status', 'version'];

// Only the combinations emitted by policy.admit and defend.guarded count.
// Never queue the caller's object or any part of a raw log line.
export function sanitize(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event) ||
      !fields.every(key => Object.hasOwn(event, key)) ||
      (Object.hasOwn(event, 'source') && event.source !== 'revive-defense')) return null;
  const { at, kind, group, status, version } = event;
  if (!Number.isSafeInteger(at) || at < 0 || at > 8_640_000_000_000_000 ||
      !Number.isSafeInteger(version) || version < 1 || !groups.includes(group) ||
      !kinds.includes(kind)) return null;
  const valid = kind === 'request' ? group === 'invalid' && rejected.includes(status)
    : kind === 'egress' ? group === 'read' && status === 502
    : kind === 'busy' || kind === 'capacity' ? status === 503
    : status === 429;
  return valid ? { at, kind, group, status, version } : null;
}

// One writer owns this private database. Stop it before importing earlier events.
export function createHistory(filename = ':memory:') {
  const db = new DatabaseSync(filename);
  const pending = [];
  // At most two inclusive windows. Never cache individual rows or loss flags.
  const windows = new Map();
  let lostAt = -1, closed = false, timer, maintenance;
  let insert, expire, size, boundary, remove, mark, expireLoss, loss, count, recent;
  let revision, expiring, trimming;
  try {
    db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA wal_autocheckpoint=256;
      CREATE TABLE IF NOT EXISTS blocks(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
        status INTEGER NOT NULL, version INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS blocks_time ON blocks(at);
      CREATE INDEX IF NOT EXISTS blocks_kind_time ON blocks(kind,at);
      CREATE TABLE IF NOT EXISTS retention(
        id INTEGER PRIMARY KEY CHECK(id=1), lost_at INTEGER NOT NULL
      ) STRICT;
    `);
    insert = db.prepare('INSERT INTO blocks(at,kind,category,status,version) VALUES(?,?,?,?,?)');
    expire = db.prepare('DELETE FROM blocks WHERE at < ?');
    size = db.prepare('SELECT count(*) AS n FROM blocks');
    boundary = db.prepare('SELECT at,id FROM blocks ORDER BY at,id LIMIT 1 OFFSET ?');
    // Delete older times and the leading ids of the last timestamp separately.
    // A tuple comparison can scan the entire burst even when evicting one row.
    remove = db.prepare('DELETE FROM blocks WHERE at=? AND id<=?');
    revision = db.prepare('PRAGMA data_version');
    expiring = db.prepare('SELECT at,kind FROM blocks WHERE at < ? LIMIT ' + (BATCH + 1));
    trimming = db.prepare('SELECT at,id,kind FROM blocks ORDER BY at,id LIMIT ?');
    mark = db.prepare(`INSERT INTO retention VALUES(1,?)
      ON CONFLICT(id) DO UPDATE SET lost_at=max(lost_at,excluded.lost_at)`);
    expireLoss = db.prepare('DELETE FROM retention WHERE lost_at < ?');
    loss = db.prepare('SELECT 1 FROM retention WHERE lost_at BETWEEN ? AND ?');
    count = db.prepare('SELECT count(*) AS n FROM blocks WHERE kind=? AND at BETWEEN ? AND ?');
    recent = db.prepare(`SELECT id,at,kind,category AS "group",status,version FROM blocks
      WHERE at BETWEEN ? AND ? ORDER BY at DESC,id DESC LIMIT 100`);
    flush(Date.now());
    maintenance = setInterval(background, 60_000).unref();
  } catch (error) {
    db.close();
    throw error;
  }

  // Apply committed changes to both previous intervals, including late inserts
  // and cap evictions. A large purge is cheaper to recount than to materialize.
  function adjust(rows, delta) {
    if (rows.length > BATCH) return windows.clear();
    for (const { at, kind } of rows) {
      for (const { start, end, counts } of windows.values()) {
        if (at >= start && at <= end && Object.hasOwn(counts, kind)) counts[kind] += delta;
      }
    }
  }

  function flush(now) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const { at, kind, group, status, version } of pending) {
        insert.run(at, kind, group, status, version);
      }
      const expired = windows.size ? expiring.all(now - DAY) : [];
      expire.run(now - DAY);
      const extra = size.get().n - MAX_ROWS;
      let trimmed = [];
      if (extra > 0) {
        // Ties must survive independently, including across restarts.
        if (windows.size && extra < BATCH) trimmed = trimming.all(extra);
        else windows.clear();
        const { at, id } = trimmed.at(-1) ?? boundary.get(extra - 1);
        expire.run(at);
        remove.run(at, id);
        mark.run(at);
      }
      if (lostAt >= 0) mark.run(lostAt);
      expireLoss.run(now - DAY);
      db.exec('COMMIT');
      if (windows.size) {
        adjust(pending, 1);
        adjust(expired, -1);
        adjust(trimmed, -1);
      }
      pending.length = 0;
      lostAt = -1;
      clearTimeout(timer);
      timer = undefined;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  // Never throw or return a pending promise from the policy callback. A stalled
  // database keeps at most one batch. A read will report a persistent failure.
  function background() {
    try {
      flush(Date.now());
    } catch {
      clearTimeout(timer);
      timer = setTimeout(background, 1000).unref();
    }
  }

  function record(event) {
    if (closed) return false;
    const item = sanitize(event);
    if (!item || item.at > Date.now()) return false;
    if (pending.length === BATCH) {
      lostAt = Math.max(lostAt, item.at);
      return false;
    }
    pending.push(item);
    if (pending.length === BATCH) background();
    else if (!timer) timer = setTimeout(background, 200).unref();
    return true;
  }

  function read(hours, now = Date.now()) {
    if (hours !== 6 && hours !== 24) throw new RangeError('Expected 6 or 24 hours');
    if (!Number.isSafeInteger(now) || now < 0) throw new RangeError('Invalid timestamp');
    if (pending.length) flush(now);
    const start = now - hours * HOUR;
    db.exec('BEGIN');
    try {
      // Pin one SQLite snapshot for rows, counters and retention. Other
      // connections invalidate the counters even on a same-size replacement.
      const latest = recent.all(start, now).map(row => {
        const event = sanitize(row);
        if (!event || !Number.isSafeInteger(row.id) || row.id < 1) throw Error('Invalid history row');
        return { id: row.id, ...event };
      });
      const version = revision.get().data_version;
      const prev = windows.get(hours);
      const slide = prev && prev.version === version && now >= prev.end && now - prev.end <= hours * HOUR / 2;
      const counts = {};
      let total = 0;
      for (const kind of kinds) {
        // For a forward step only the two edges can change. Fall back to
        // the original indexed count for reversed clocks or large jumps.
        if (!slide) counts[kind] = count.get(kind, start, now).n;
        else if (now === prev.end) counts[kind] = prev.counts[kind];
        else counts[kind] = prev.counts[kind] - count.get(kind, prev.start, start - 1).n
          + count.get(kind, prev.end + 1, now).n;
        total += counts[kind];
      }
      const truncated = !!loss.get(start, now);
      db.exec('COMMIT');
      windows.set(hours, { version, start, end: now, counts });
      return { total, counts: { ...counts }, latest, truncated };
    } catch (error) {
      windows.clear();
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearInterval(maintenance);
    try {
      if (pending.length) flush(Date.now());
    } finally {
      db.close();
    }
  }

  return { record, read, close };
}
