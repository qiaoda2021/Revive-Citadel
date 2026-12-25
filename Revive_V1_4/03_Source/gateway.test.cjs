'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('./gateway.js');
const {evaluate} = globalThis.SiteGate;
const columns = ['reason', 'count', 'id', 'name', 'contact', 'note', 'secret', 'service', 'status'];
const counts = {size: 3, damage: 2, wrong: 1, other: 0};
const base = {purpose: 'returns', engine: 'local', target: 'board', fields: ['reason', 'count'],
  serverEnforced: true, approved: true, counts};
const rows = [
  {reason: 'size', count: 3}, {reason: 'damage', count: 2},
  {reason: 'wrong', count: 1}, {reason: 'other', count: 0}
];
const health = [{service: 'storefront', status: 'demo_ok'}, {service: 'backup', status: 'demo_review'}];
const check = overrides => evaluate({...base, ...overrides});
function denied(result, why, removed = []) {
  assert.deepEqual(result, {read: 'deny', why, granted: [], removed, delivery: 'deny',
    exitWhy: 'read', payload: [], delivered: []});
}

test('Full requests are narrowed to aggregate fields before AI access', () => {
  assert.deepEqual(check({fields: [...columns].reverse()}), {
    read: 'trim', why: 'ok', granted: ['reason', 'count'], removed: columns.slice(2),
    delivery: 'allow', exitWhy: 'ok', payload: rows, delivered: rows
  });
});

test('Health is fixture-only and accepts no private values', () => {
  const {counts: _, ...request} = {...base, purpose: 'health', fields: columns};
  const r = evaluate(request);
  assert.deepEqual(r.payload, health);
  assert.deepEqual(r.delivered, health);
  assert.deepEqual(r.removed, columns.slice(0, 7));
  denied(evaluate({...request, status: 'private'}), 'invalid');
  denied(check({purpose: 'health', fields: ['count', 'id']}), 'scope', ['count', 'id']);
});

test('Server guard, explicit authorization and local engine are all required', () => {
  denied(check({serverEnforced: false, approved: false, engine: 'cloud'}), 'server', base.fields);
  denied(check({approved: false, engine: 'cloud'}), 'approval', base.fields);
  denied(check({engine: 'cloud'}), 'cloud', base.fields);
  denied(check({fields: []}), 'scope');
  denied(check({fields: ['secret', 'contact']}), 'scope', ['contact', 'secret']);
});

test('Single-column reads cannot deliver; destination is checked independently', () => {
  const one = check({fields: ['count', 'name']});
  assert.deepEqual(one.payload, [3, 2, 1, 0].map(count => ({count})));
  assert.equal(one.exitWhy, 'incomplete');
  assert.deepEqual(one.delivered, []);
  const outside = check({target: 'outside'});
  assert.deepEqual(outside.payload, rows);
  assert.equal(outside.exitWhy, 'outside');
  assert.equal(outside.delivery, 'deny');
  assert.deepEqual(outside.delivered, []);
  assert.equal(check({target: 'outside', fields: ['count']}).exitWhy, 'outside');
});

test('Unknown inputs, duplicate fields, type coercion and incomplete requests fail closed', () => {
  for (const bad of [null, undefined, 'request', false, [], {}, new Date(), Object.create(base)]) {
    denied(evaluate(bad), 'invalid');
  }
  for (const k of Object.keys(base)) {
    const request = {...base}; delete request[k];
    denied(evaluate(request), 'invalid');
  }
  for (const patch of [
    {purpose: 'constructor'}, {purpose: {}}, {engine: 'local '}, {target: 'OWNER-PRIVATE'},
    {fields: ['count', 'count']}, {fields: [...columns, 'extra']}, {fields: ['reason', 'OWNER-PRIVATE']},
    {fields: ['__proto__']}, {fields: ['reason', null]}, {fields: [['reason']]}, {fields: 'count'},
    {fields: new Array(2)}, {fields: Object.assign(['count'], {extra: 1})},
    {approved: 'true'}, {serverEnforced: 1}, {approved: new Boolean(true)}, {arbitrary: 'OWNER-PRIVATE'},
    {[Symbol()]: 'OWNER-PRIVATE'}, JSON.parse('{"__proto__":{"name":"OWNER-PRIVATE"}}')
  ]) denied(check(patch), 'invalid');
});

test('Category counts must be exact, nonnegative and within the 100-ticket cap', () => {
  for (const badCounts of [null, '3', [], {size: 3}, {...counts, note: 'private'},
    ...[-1, 0.5, Infinity, NaN, '3', true, 98, Number.MAX_SAFE_INTEGER, 4n].map(size => ({...counts, size}))]) {
    denied(check({counts: badCounts}), 'invalid');
  }
  assert.equal(check({counts: {...counts, size: 97}}).delivered[0].count, 97);
  assert.equal(check({counts: {size: 0, damage: 0, wrong: 0, other: 0}}).delivered.length, 4);
});

test('Accessors and malformed objects are not dereferenced or echoed', () => {
  let reads = 0;
  const getter = {enumerable: true, get() { reads++; throw Error('private'); }};
  denied(evaluate(Object.defineProperty({...base}, 'approved', getter)), 'invalid');
  denied(check({counts: Object.defineProperty({...counts}, 'size', getter)}), 'invalid');
  denied(check({fields: Object.defineProperty(['count'], '0', getter)}), 'invalid');
  denied(evaluate(Object.defineProperty({...base}, 'private', {value: 42})), 'invalid');
  const handle = Proxy.revocable({}, {}); handle.revoke();
  denied(evaluate(handle.proxy), 'invalid');
  assert.equal(reads, 0);
});

test('The request, visible data and delivered data do not share writable state', () => {
  const before = structuredClone(base);
  for (const purpose of ['returns', 'health']) {
    const r = check({purpose, fields: columns});
    r.payload[0].fake = 'private';
    assert.deepEqual(r.delivered, purpose === 'returns' ? rows : health);
    r.delivered[0].fake = 'private';
    r.granted.push('note');
    assert.deepEqual(check({purpose, fields: columns}).delivered, purpose === 'returns' ? rows : health);
  }
  assert.deepEqual(base, before);
});

test('All 512 field subsets x 32 task/engine/target/authorization combinations', () => {
  let total = 0;
  for (const purpose of ['returns', 'health']) {
    const ref = purpose === 'returns' ? rows : health;
    const whitelist = Object.keys(ref[0]);
    for (let mask = 0; mask < 512; mask++) {
      const fields = columns.filter((k, i) => mask & (1 << i));
      const allowed = whitelist.filter(k => fields.includes(k));
      const dropped = fields.filter(k => !whitelist.includes(k));
      for (const engine of ['local', 'cloud'])
        for (const target of ['board', 'outside'])
          for (const approved of [false, true])
            for (const serverEnforced of [false, true]) {
              const r = check({purpose, fields, engine, target, approved, serverEnforced});
              total++;
              if (!serverEnforced || !approved || engine === 'cloud' || !allowed.length) {
                denied(r, !serverEnforced ? 'server' : !approved ? 'approval' : engine === 'cloud' ? 'cloud' : 'scope', fields);
                continue;
              }
              assert.deepEqual(r.granted, allowed);
              assert.deepEqual(r.removed, dropped);
              assert.equal(r.read, dropped.length ? 'trim' : 'allow');
              assert.deepEqual(r.payload, ref.map(source => {
                const row = {};
                for (const k of allowed) row[k] = source[k];
                return row;
              }));
              const canSend = target === 'board' && allowed.length === 2;
              assert.equal(r.delivery, canSend ? 'allow' : 'deny');
              assert.deepEqual(r.delivered, canSend ? ref : []);
            }
    }
  }
  assert.equal(total, 16384);
});
