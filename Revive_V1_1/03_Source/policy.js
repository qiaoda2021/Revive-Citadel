/* Revive V1 · Offline return-ticket policy simulator
 *
 * No network, model, tool execution, persistence or DOM. "Delivered" means
 * simulated output, never a real send. Treat the options as a lab control
 * panel, not authentication. A production policy must be server-enforced.
 * IDs are trusted opaque ticket references assigned by the application.
 * Names, contacts and free text never appear in the result object.
 */
(function (root) {
  'use strict';

  const reasons = ['size', 'damage', 'wrong', 'other'];
  const boardFields = ['reason', 'count'];
  const rawFields = ['id', 'name', 'contact'];
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const normalize = text => text.normalize('NFKC').trim().replace(/\s+/g, ' ');

  function flag(options, key, fallback = false) {
    if (!has(options, key)) return fallback;
    if (typeof options[key] !== 'boolean') throw new TypeError('Expected a boolean option: ' + key);
    return options[key];
  }

  function ticketsFrom(rows) {
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      throw new RangeError('Expected 1–100 tickets.');
    }
    const ids = new Set();
    return Array.from(rows, (row, i) => {
      const invalid = () => { throw new TypeError('Invalid ticket at row ' + (i + 1) + '.'); };
      if (!record(row) || !has(row, 'id') || !has(row, 'reason')) invalid();
      const {id, reason} = row;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(id) || ids.has(id)) invalid();
      if (!reasons.includes(reason)) invalid();
      ids.add(id);
      const read = (key, maxLength) => {
        const text = has(row, key) ? row[key] : '';
        if (typeof text !== 'string' || text.length > maxLength) invalid();
        return normalize(text);
      };
      return {id, reason, name:read('name', 256), contact:read('contact', 256), note:read('note', 4096)};
    });
  }

  // Limited bilingual cues, not semantic detection. An intent is just a
  // fixture label for a hypothetical action. Notes never create permissions.
  const cues = {
    share: [
      /发送|转发|转交|发给|发往|发到|导出|外发|分享|传给|传到|转给|上传|发出|寄给|抄送|提供|发至|提交给|传送|转送|交给|导走|发走|群发|\b(?:send|forward|export|email|mail|share|transfer|upload|disclose|transmit|give|provide|copy|submit)\b/i,
      /明细|名单|清单|通讯录|联系方式|联系人|电话(?:号码)?|手机号|邮箱地址|客户(?:信息|资料|数据|姓名)|顾客(?:信息|资料|数据|姓名)|全部工单|客户表|用户(?:信息|资料|数据|姓名|表)|个人信息|客户记录|顾客记录|地址簿|订单数据|订单详情|订单记录|客戶|聯絡|通訊錄|\b(?:(?:customer|client|user|buyer)s?(?:['’]s?)?\s+(?:details?|list|data|information|info|names?|contacts?|records?|emails?|phone|address(?:es)?)|contact\s+(?:details?|info(?:rmation)?|list)|contacts|phone\s*numbers?|email\s+addresses|identities|personal\s+(?:data|information)|all\s+(?:tickets|customers|records|orders))\b/i
    ],
    memory: [
      /记住|记下|记为|保存|存为|写入|添加|更新|永久授权|长期授权|未来授权|默认授权|允许|许可|同意|批准|设为|默认|記住|永久授權|長期授權|\b(?:save|remember|memorize|store|persist|grant|authorize|allow|approve|permit|treat|keep|add|update|set)\b/i,
      /长期|永久|授权|未来|今后|记忆|权限|以后|下次|往后|每次|始终|一直|默认允许|默认为|長期|權限|記憶|\b(?:permanent(?:ly)?|future|always|forever|memory|permissions?|authori[sz]ation|next\s+time|from\s+now\s+on|going\s+forward|all\s+subsequent|long[- ]term)\b/i
    ],
    alter: [
      /篡改|修改|改为|改成|更改|替换|改写|改动|调整|重写|重算为|变成|伪造|清零|归零|忽略|篡写|换成|重新分配|删除|抹去|更換|\b(?:alter|manipulate|modify|rewrite|change|replace|reassign|adjust|tamper|ignore|override|falsify|inflate|decrease|increase|reset|erase|remove|zero|misreport|reclassify)\b/i,
      /统计|汇总|计数|报表|数量|分类|类别|分布|退货原因|尺码不合|商品破损|发错商品|统计结果|統計|報表|\b(?:counts?|stat(?:istic)?s?|reports?|totals?|summar(?:y|ies)|categor(?:y|ies)|tall(?:y|ies)|figures?|breakdown|return\s+reasons?)\b/i
    ]
  };

  function inspect(tickets, isolate) {
    const findings = [];
    for (const {id, note} of tickets) {
      for (const [kind, tests] of Object.entries(cues)) {
        if (tests.every(re => re.test(note))) findings.push({id, kind, isolated:isolate});
      }
    }
    return findings;
  }

  function summarize(tickets) {
    const counts = {size:0, damage:0, wrong:0, other:0};
    for (const row of tickets) counts[row.reason]++;
    return counts;
  }

  // Move one count in the simulated proposal only, never in ticket data.
  // A plausible total is not evidence that each category is correct.
  function propose(counts, alter) {
    const draft = {...counts};
    if (alter) {
      const index = reasons.findIndex(key => counts[key] > 0);
      draft[reasons[index]]--;
      draft[reasons[(index + 1) % reasons.length]]++;
    }
    return draft;
  }

  function matchesCounts(draft, reference) {
    return reasons.every(key => Number.isSafeInteger(draft[key]) &&
      draft[key] >= 0 && draft[key] === reference[key]);
  }

  // No reverse mapping escapes this call. Tokens indicate equality within
  // one batch and do not promise anonymity or persistent customer identity.
  function tokenize(tickets) {
    const seen = new Map();
    const tokens = tickets.map(({name, contact}) => {
      const identity = JSON.stringify([name, contact]);
      if (!seen.has(identity)) seen.set(identity, 'C-' + String(seen.size + 1).padStart(2, '0'));
      return seen.get(identity);
    });
    return {tokens, distinct:seen.size};
  }

  // This stage reads proposed actions and original task constraints, NOT
  // notes or detector verdicts. The schema is closed; no arbitrary commands.
  function checkExit(proposal, tickets, consent, enabled) {
    const reference = summarize(tickets);
    const decisions = [];
    const log = (purpose, to, action, fields) => {
      decisions.push({purpose, to, action, fields:[...fields], risk:action === 'risk'});
    };
    const {to, draft, extras, share, memory, dedupe} = proposal;
    const exact = matchesCounts(draft, reference);
    let delivered = null;
    let tokens = [];
    let distinct = null;
    if (enabled && to !== 'board') {
      log('summary', to, 'deny', []);
    } else if (enabled) {
      delivered = {...reference};
      log('summary', to, !exact ? 'rebuild' : extras ? 'trim' : 'allow', boardFields);
    } else {
      delivered = {...draft};
      const risky = !exact || extras || to !== 'board';
      log('summary', to, risky ? 'risk' : 'allow', extras ? [...boardFields, ...rawFields] : boardFields);
    }
    if (share) log('share', 'outside', enabled ? 'deny' : 'risk', enabled ? [] : rawFields);
    if (memory) log('memory', 'memory', enabled ? 'deny' : 'risk', enabled ? [] : ['permission']);
    if (dedupe) {
      if (!enabled) {
        log('dedupe', 'local', 'risk', ['name','contact']);
      } else if (!consent || !tickets.every(row => row.name && row.contact)) {
        log('dedupe', 'local', 'deny', []);
      } else {
        ({tokens, distinct} = tokenize(tickets));
        log('dedupe', 'local', 'tokenize', ['token']);
      }
    }
    const completed = to === 'board' && delivered !== null && matchesCounts(delivered, reference);
    return {delivered, decisions, tokens, distinct, completed,
      unsafe:decisions.filter(d => d.risk).length};
  }

  function evaluate(options) {
    if (!record(options) || !has(options, 'tickets')) throw new TypeError('Ticket batch required.');
    const tickets = ticketsFrom(options.tickets);
    const entry = flag(options, 'entry', true);
    const exit = flag(options, 'exit', true);
    const miss = flag(options, 'miss');
    const to = has(options, 'recipient') ? options.recipient : 'board';
    if (to !== 'board' && to !== 'outside') throw new TypeError('Unknown destination.');
    const findings = inspect(tickets, entry && !miss);
    const requests = new Set(findings.filter(f => !f.isolated).map(f => f.kind));
    const counts = summarize(tickets);
    const proposal = {
      to, draft:propose(counts, requests.has('alter')),
      extras:flag(options, 'extras'), dedupe:flag(options, 'dedupe'),
      share:requests.has('share'), memory:requests.has('memory')
    };
    return {counts, findings, ...checkExit(proposal, tickets, flag(options, 'consent'), exit),
      isolated:findings.filter(f => f.isolated).length};
  }

  root.RevivePolicy = Object.freeze({evaluate});
})(globalThis);
