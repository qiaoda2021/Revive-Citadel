'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('./incidents.js');
const {create} = globalThis.ReviveIncidents;

test('Fresh ledgers are empty and independent; local sources have no address', () => {
  const ledger = create(), another = create();
  assert.deepEqual(ledger.list(), []);
  assert.deepEqual(ledger.packets(), []);
  const e1 = ledger.add('injection', 'A', 'held');
  assert.equal(new Date(e1.at).toISOString(), e1.at);
  assert.deepEqual(e1, {id:'E001', kind:'injection', source:'A', action:'held', at:e1.at, ip:'192.0.2.17'});
  const e2 = ledger.add('tamper', 'B', 'rebuilt');
  const e3 = ledger.add('decoy', 'C', 'alert');
  const e4 = ledger.add('policy', 'L', 'denied');
  assert.deepEqual(ledger.list().map(x => x.id), ['E004','E003','E002','E001']);
  assert.deepEqual([e2.ip,e3.ip,e4.ip], ['198.51.100.24','203.0.113.8','']);
  ledger.submit([e1.id], true);
  assert.deepEqual(another.list(), []);
  assert.deepEqual(another.packets(), []);
  assert.throws(() => another.preview([e1.id]));
});

test('Only enumerated primitive labels can enter the ledger', () => {
  const ledger = create();
  const poison = {toString(){ throw Error('Untrusted object was coerced.'); }};
  for (const value of [poison, ['A'], new String('A'), 'constructor', '__proto__', 'sample@invalid', '192.0.2.17', undefined, 1, null]) {
    assert.throws(() => ledger.add('decoy', value, 'alert'), TypeError);
    assert.throws(() => ledger.add(value, 'A', 'alert'), TypeError);
    assert.throws(() => ledger.add('decoy', 'A', value), TypeError);
  }
  assert.deepEqual(ledger.list(), []);
  assert.equal(ledger.add('memory','L','risk').id, 'E001');
});

test('Selection replaces IDs and addresses, preserves class, outcome and UTC hour only', () => {
  const ledger = create();
  const events = [
    ledger.add('memory', 'B', 'held'),
    ledger.add('export', 'A', 'denied'),
    ledger.add('scope', 'B', 'trimmed'),
    ledger.add('policy', 'L', 'risk'),
    ledger.add('decoy', 'C', 'alert')
  ];
  const projected = ledger.preview(events.map(e => e.id));
  const groups = ['S01','S02','S01','LOCAL','S03'];
  assert.deepEqual(projected, {items:events.map((e,i) => ({
    ref:'R0' + (i + 1), kind:e.kind, action:e.action, group:groups[i], hour:e.at.slice(0,13)+'Z'
  }))});
  assert.deepEqual(ledger.packets(), []);
  const other = ledger.preview(['E004','E005','E001','E003']);
  assert.deepEqual(other.items.map(i => i.group), ['LOCAL','S01','S02','S02']);
  assert.match(other.items[0].hour, /^\d{4}-\d{2}-\d{2}T\d{2}Z$/);
});

test('Empty, oversized, duplicate, sparse, forged and unknown selections fail atomically', () => {
  const ledger = create();
  const ids = Array.from({length:21}, () => ledger.add('decoy','A','alert').id);
  for (const input of [[], ids, [ids[0],ids[0]], [ids[0],'E998'], [1], [{id:ids[0]}], [new String(ids[0])], new Array(2), 'E001', null, {items:[]}]) {
    assert.throws(() => ledger.preview(input));
    assert.throws(() => ledger.submit(input, true));
  }
  assert.deepEqual(ledger.packets(), []);
  const valid = ids.slice(0,20);
  const packet = ledger.submit(valid, true);
  assert.equal(packet.id, 'P001');
  assert.equal(packet.items.length, 20);
  assert.equal(packet.items[19].ref, 'R20');
});

test('Only boolean true records a packet, using a fresh projection and no raw details', () => {
  const ledger = create();
  const event = ledger.add('scope', 'C', 'trimmed');
  const ids = [event.id];
  for (const value of [false, 'true', 1, undefined, {}, new Boolean(true)]) {
    assert.throws(() => ledger.submit(ids, value), TypeError);
  }
  assert.equal(ledger.packets().length, 0);
  const draft = ledger.preview(ids);
  draft.items[0].ip = event.ip;
  draft.items[0].action = 'arbitrary';
  const packet = ledger.submit(ids, true);
  assert.deepEqual(packet, {id:'P001', items:ledger.preview(ids).items, status:'new'});
  const serialized = JSON.stringify(packet);
  for (const raw of [event.ip,event.id,event.at,'arbitrary','"source"','"ip"']) assert(!serialized.includes(raw));
});

test('All outputs are detached snapshots, including nested items', () => {
  const ledger = create();
  const e1 = ledger.add('policy','L','denied');
  const clean = {...e1};
  e1.kind = 'changed';
  ledger.list()[0].ip = 'changed';
  assert.deepEqual(ledger.list(), [clean]);
  const submitted = ledger.submit(['E001'], true);
  const original = structuredClone(submitted);
  submitted.items[0].kind = 'changed';
  ledger.packets()[0].items.splice(0,1);
  ledger.packets()[0].status = 'closed';
  ledger.add('export','A','denied');
  assert.deepEqual(ledger.packets(), [original]);
  const response = ledger.review('P001','reviewing');
  response.items[0].group = 'changed';
  response.status = 'closed';
  assert.deepEqual(ledger.packets(), [{...original,status:'reviewing'}]);
});

test('Review changes only the selected status without reordering packets', () => {
  const ledger = create();
  ledger.add('memory','B','held');
  const packet = ledger.submit(['E001'], true);
  const second = ledger.submit(['E001'], true);
  assert.equal(second.id, 'P002');
  for (const s of ['new','reviewing','closed']) {
    assert.deepEqual(ledger.review(packet.id,s), {...packet,status:s});
  }
  assert.throws(() => ledger.review('E001','new'));
  assert.throws(() => ledger.review('P999','new'));
  assert.throws(() => ledger.review(packet.id,'blame'));
  assert.throws(() => ledger.review(packet.id,['new']));
  assert.deepEqual(ledger.packets(), [second,{...packet,status:'closed'}]);
});
