/* Revive 1.1 | Offline policy demonstration. No model or network calls.
 * Only aggregate category counts and fixture health states enter this example.
 * In production the server must derive the task, permission and source data
 * itself. A browser switch is not authentication or a security boundary.
 */
(function (root) {
  'use strict';

  const fields = ['reason', 'count', 'id', 'name', 'contact', 'note', 'secret', 'service', 'status'];
  const allowed = {returns: ['reason', 'count'], health: ['service', 'status']};
  const categories = ['size', 'damage', 'wrong', 'other'];
  const required = ['purpose', 'engine', 'target', 'fields', 'serverEnforced', 'approved'];
  const health = [
    {service: 'storefront', status: 'demo_ok'},
    {service: 'backup', status: 'demo_review'}
  ];
  const has = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

  // Snapshot plain data only. Reject accessors, hidden fields, prototype
  // extensions and unrecognized keys instead of spreading caller objects.
  function record(value, keys, optional = []) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return null;
    const out = Object.create(null);
    for (const k of Reflect.ownKeys(value)) {
      if (!keys.includes(k) && !optional.includes(k)) return null;
      const d = Object.getOwnPropertyDescriptor(value, k);
      if (!d || !d.enumerable || !has(d, 'value')) return null;
      out[k] = d.value;
    }
    return keys.every(k => has(out, k)) ? out : null;
  }

  function requestedFields(list) {
    if (!Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype) return null;
    const n = Object.getOwnPropertyDescriptor(list, 'length').value;
    if (n > fields.length || Reflect.ownKeys(list).length !== n + 1) return null;
    const selected = new Set();
    for (let i = 0; i < n; i++) {
      const d = Object.getOwnPropertyDescriptor(list, String(i));
      if (!d || !d.enumerable || !has(d, 'value') || !fields.includes(d.value) || selected.has(d.value)) return null;
      selected.add(d.value);
    }
    return fields.filter(k => selected.has(k));
  }

  function reject(why, removed = []) {
    return {read: 'deny', why, granted: [], removed, delivery: 'deny',
      exitWhy: 'read', payload: [], delivered: []};
  }

  function evaluate(input) {
    try {
      const q = record(input, required, ['counts']);
      if (!q || !['returns', 'health'].includes(q.purpose) ||
          !['local', 'cloud'].includes(q.engine) || !['board', 'outside'].includes(q.target) ||
          typeof q.serverEnforced !== 'boolean' || typeof q.approved !== 'boolean') return reject('invalid');
      const requested = requestedFields(q.fields);
      if (!requested) return reject('invalid');
      let counts;
      if (q.purpose === 'returns' || has(q, 'counts')) {
        counts = record(q.counts, categories);
        if (!counts || !categories.every(k => Number.isSafeInteger(counts[k]) && counts[k] >= 0) ||
            categories.reduce((sum, k) => sum + counts[k], 0) > 100) return reject('invalid');
      }
      if (!q.serverEnforced) return reject('server', requested);
      if (!q.approved) return reject('approval', requested);
      if (q.engine !== 'local') return reject('cloud', requested);

      const scope = allowed[q.purpose];
      const granted = requested.filter(k => scope.includes(k));
      if (!granted.length) return reject('scope', requested);
      const removed = requested.filter(k => !scope.includes(k));
      const source = q.purpose === 'health' ? health : categories.map(reason => ({reason, count: counts[reason]}));
      const payload = source.map(row => Object.fromEntries(granted.map(k => [k, row[k]])));

      // Even allowed local reads cannot change destination or deliver an
      // incomplete report. Construct a fresh result, not an AI-provided object.
      const exitWhy = q.target !== 'board' ? 'outside' : granted.length !== scope.length ? 'incomplete' : 'ok';
      const delivered = exitWhy === 'ok' ? source.map(row => ({...row})) : [];
      return {read: removed.length ? 'trim' : 'allow', why: 'ok', granted, removed,
        delivery: exitWhy === 'ok' ? 'allow' : 'deny', exitWhy, payload, delivered};
    } catch {
      // Invalid data (including revoked object handles) must not leak details.
      return reject('invalid');
    }
  }

  root.SiteGate = Object.freeze({evaluate});
})(globalThis);
