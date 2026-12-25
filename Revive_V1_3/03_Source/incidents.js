// Revive V1.1 · in-memory defensive event log and simulated handoff.
// Demonstration only. No network, endpoints, user-supplied addresses or identity claims.
// A UI confirmation represents a rehearsal step, not authentication or legal authority.
(function (root) {
  'use strict';
  const kinds = new Set(['injection', 'memory', 'export', 'tamper', 'scope', 'policy', 'decoy', 'automation']);
  const actions = new Set(['held', 'denied', 'trimmed', 'rebuilt', 'alert', 'risk', 'limited']);
  const statuses = new Set(['new', 'reviewing', 'closed']);
  const addresses = new Map([
    ['A', '192.0.2.17'], ['B', '198.51.100.24'], ['C', '203.0.113.8'], ['L', '']
  ]);

  function code(prefix, number, digits) {
    return prefix + String(number).padStart(digits, '0');
  }

  function copyPacket({id, items, status}) {
    return {id, items:items.map(item => ({...item})), status};
  }

  function create() {
    const events = new Map();
    const packets = new Map();

    function add(kind, source, action) {
      if (!kinds.has(kind) || !addresses.has(source) || !actions.has(action)) {
        throw new TypeError('Unknown event kind, simulated source or action.');
      }
      const id = code('E', events.size + 1, 3);
      const event = {id, kind, source, action, at:new Date().toISOString(), ip:addresses.get(source)};
      events.set(id, event);
      return {...event};
    }

    function preview(ids) {
      if (!Array.isArray(ids)) throw new TypeError('Expected an array of event IDs.');
      const n = ids.length;
      if (n < 1 || n > 20) throw new RangeError('Select 1 to 20 events.');
      const items = [];
      const groups = new Map();
      const seen = new Set();
      for (let i = 0; i < n; i++) {
        const id = Object.hasOwn(ids, i) ? ids[i] : undefined;
        const event = events.get(id);
        if (!event || seen.has(id)) throw new TypeError('Unknown or repeated event ID.');
        seen.add(id);
        // Group labels only express equality in this one selection. Do not join
        // packets on these labels. They do not establish who caused an event.
        const {kind, source, action, at} = event;
        let group = 'LOCAL';
        if (source !== 'L') {
          if (!groups.has(source)) groups.set(source, code('S', groups.size + 1, 2));
          group = groups.get(source);
        }
        // Construct from permitted labels only; never spread the original event.
        items.push({ref:code('R', i + 1, 2), kind, action, group, hour:at.slice(0, 13) + 'Z'});
      }
      return {items};
    }

    function submit(ids, confirmed) {
      if (confirmed !== true) throw new TypeError('Explicit confirmation required.');
      // Recompute the projection rather than accepting mutable UI preview content.
      const {items} = preview(ids);
      const id = code('P', packets.size + 1, 3);
      const packet = {id, items, status:'new'};
      packets.set(id, packet);
      return copyPacket(packet);
    }

    function review(id, status) {
      const packet = packets.get(id);
      if (!packet || !statuses.has(status)) throw new TypeError('Unknown packet or review status.');
      packet.status = status;
      return copyPacket(packet);
    }

    return Object.freeze({
      add,
      list:() => Array.from(events.values(), event => ({...event})).reverse(),
      preview,
      submit,
      packets:() => Array.from(packets.values(), copyPacket).reverse(),
      review
    });
  }

  root.ReviveIncidents = Object.freeze({create});
})(globalThis);
