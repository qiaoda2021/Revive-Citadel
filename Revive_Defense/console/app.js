'use strict';

const byId = id => document.getElementById(id);
const groups = {
  asset: '页面资源', read: '会话与商城', dashboard: '后台查询', write: '业务操作',
  account: '账号操作', review: '审核与报告', invalid: '入口校验'
};
const reasons = {
  rate: '访问频率过高', concurrency: '同时请求过多', cooldown: '冷却期间再次访问',
  busy: '处理繁忙，暂缓访问', capacity: '超出接入容量', egress: '商城列表未通过响应检查'
};
const requests = {
  400: '请求参数或格式无效', 403: '来源校验未通过', 404: '接口未开放', 405: '请求方法不允许',
  408: '接收请求内容超时', 411: '缺少有效请求长度', 413: '请求内容过大', 414: '请求地址过长', 415: '内容类型或编码不支持',
  417: '请求条件不支持'
};
const profiles = { normal: '标准防护', guarded: '临时加严' };
const kinds = ['request', ...Object.keys(reasons)];
const number = n => n.toLocaleString('zh-CN');
const pad = n => String(n).padStart(2, '0');
function localTime(ms) {
  const date = new Date(ms);
  return pad(date.getMonth() + 1) + '/' + pad(date.getDate()) + ' ' +
    [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
}

// Only the seven block types returned by the history API have defined meanings.
// An incomplete payload must not be interpreted as an empty reporting period.
function valid({ now, hours, counts, total, latest, profile, truncated }, period) {
  if (hours !== period || !Number.isSafeInteger(now) || now < 0 || now > 8640000000000000 ||
      !Object.hasOwn(profiles, profile) || typeof truncated !== 'boolean' ||
      !Number.isSafeInteger(total) || total < 0 || !Array.isArray(latest) ||
      latest.length !== Math.min(total, 100) ||
      !kinds.every(k => Number.isSafeInteger(counts?.[k]) && counts[k] >= 0) ||
      kinds.reduce((n, k) => n + counts[k], 0) !== total) return false;
  const left = { ...counts };
  return latest.every(({ id, at, kind, group, status }) => {
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(at) ||
        at > now || at < now - hours * 3600000 || !Number.isInteger(status) ||
        !Object.hasOwn(groups, group) || !kinds.includes(kind) || --left[kind] < 0) return false;
    if (kind === 'request') return group === 'invalid' && Object.hasOwn(requests, status);
    if (kind === 'egress') return group === 'read' && status === 502;
    return status === (kind === 'busy' || kind === 'capacity' ? 503 : 429);
  });
}

function summary({ hours, counts, total, truncated }, traffic) {
  if (!total) return truncated
    ? ['本时段的记录不完整', '留存记录中未见拦截，无法判断整个时段的情况。']
    : ['近 ' + hours + ' 小时暂无拦截', '如有顾客反馈操作失败，请核对店铺的业务记录和服务状态。'];
  if (counts.egress) return ['商城列表可能加载失败',
    '有 ' + number(counts.egress) + ' 次商城响应未交付。请先核对列表内容和访问权限，再确认顾客能否浏览。'];
  if (traffic) return ['部分访问可能需要重试',
    '有 ' + number(traffic) + ' 次访问受限。请对照顾客反馈的时间，检查是否集中在登录或提交操作。'];
  return ['部分请求未到达店铺',
    '如有顾客反馈操作失败，请按时间核对请求格式和页面入口。'];
}

const scroll = document.querySelector('.scroll');
const events = byId('events');
function row(event) {
  const li = document.createElement('li');
  li.className = 'row';
  li.dataset.event = event.id;
  function cell(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    li.append(node);
    return node;
  }
  cell('time', localTime(event.at)).dateTime = new Date(event.at).toISOString();
  cell('span', groups[event.group]);
  cell('b', event.kind === 'request' ? requests[event.status] : reasons[event.kind]);
  cell('small', 'HTTP ' + event.status);
  return li;
}

const sources = { local: '本地分析', ai: 'AI 复核', fallback: '本地分析' };
const fields = ['impact', 'next', 'evidence'];
function readAnalysis(value) {
  if (!value || typeof value.source !== 'string' || !Object.hasOwn(sources, value.source)) return;
  const result = { source: value.source };
  for (const name of fields) {
    const text = value[name];
    if (typeof text !== 'string' || !text.trim() || text.length > 300 ||
        /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text)) return;
    result[name] = text.trim();
  }
  return result;
}

// A review is scoped to one owner and event set. Poll timestamps change even
// when the underlying records do not. Neither text nor IDs go into storage.
let snapshot;
function clearAnalysis() {
  snapshot?.pending?.abort();
  snapshot = undefined;
  byId('analysis').hidden = true;
  byId('review-options').hidden = true;
  byId('review-status').textContent = '';
  byId('analysis-source').textContent = '';
  delete byId('analysis-source').dataset.source;
  for (const name of fields) byId('analysis-' + name).textContent = '';
}
function showAnalysis() {
  const { local, reviewed, canReview, pending, stale, message } = snapshot;
  // The comparison window rolls even when the reviewed event set is unchanged.
  const result = reviewed ? { ...reviewed, evidence: local.evidence } : local;
  const badge = byId('analysis-source');
  badge.textContent = sources[result.source];
  badge.dataset.source = result.source;
  for (const name of fields) byId('analysis-' + name).textContent = result[name];
  byId('review-options').hidden = !canReview;
  byId('review').disabled = !canReview || !!pending || !!stale;
  const status = byId('review-status');
  if (status.textContent !== message) status.textContent = message;
  byId('analysis').hidden = false;
}
function syncAnalysis(data, owner, ai) {
  const local = readAnalysis(data.analysis);
  if (local?.source !== 'local') return clearAnalysis();
  const { hours, total, latest, counts, profile, truncated } = data;
  const key = JSON.stringify([owner, ai, hours, total, profile, truncated, kinds.map(k => counts[k]),
    latest.map(e => [e.id, e.at, e.kind, e.group, e.status, e.version])]);
  if (snapshot?.key !== key) {
    clearAnalysis();
    snapshot = { key, owner, ai, canReview: ai && !truncated && total > 0,
      request: { hours, latestId: latest[0]?.id, total }, message: '' };
  }
  snapshot.local = local;
  showAnalysis();
}
async function review() {
  const current = snapshot;
  if (!current?.canReview || current.pending || current.stale || document.hidden) return;
  const controller = current.pending = new AbortController();
  current.reviewed = undefined;
  current.message = '正在复核分类统计…';
  showAnalysis();
  try {
    const reply = await fetch('/api/revive/defense-review', {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-Revive-User': String(current.owner) },
      body: JSON.stringify(current.request),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    });
    if (current !== snapshot) return;
    if (reply.status === 401 || reply.status === 403) {
      stop();
      return denied(reply.status === 403);
    }
    if (reply.status === 409) {
      current.stale = true;
      current.message = '记录已变化，请刷新后再复核。';
    } else if (reply.status === 429) {
      current.message = '复核次数已达上限，请稍后再试。';
    } else {
      if (reply.status !== 200 || !/^application\/json(?:;|$)/i.test(reply.headers.get('content-type'))) throw Error();
      const result = readAnalysis((await reply.json()).analysis);
      if (current !== snapshot) return;
      if (!result) throw Error();
      current.reviewed = result;
      current.message = result.source === 'ai' ? '复核完成，请结合店铺记录判断。'
        : 'AI 复核未完成，当前显示本地分析。';
    }
  } catch {
    current.message = '暂时无法复核，已保留本地分析。';
  } finally {
    if (current === snapshot) {
      current.pending = undefined;
      showAnalysis();
    }
  }
}
byId('review').addEventListener('click', review);

function render(data, owner, ai) {
  const { latest, counts, total, profile, now, truncated } = data;
  const traffic = total - counts.request - counts.egress;
  byId('synced').textContent = localTime(now) + ' 更新';
  byId('synced').dateTime = new Date(now).toISOString();
  byId('profile').textContent = profiles[profile];
  byId('total').textContent = (truncated ? '已记录 ' : '共拦截 ') + number(total) + ' 次';
  [byId('impact').textContent, byId('advice').textContent] = summary(data, traffic);
  byId('partial').hidden = !truncated;
  byId('request').textContent = number(counts.request);
  byId('traffic').textContent = number(traffic);
  byId('egress').textContent = number(counts.egress);
  byId('range').textContent = latest.length ? '最近 ' + latest.length + ' 条 · 由新到旧' : '';
  byId('empty').hidden = !!latest.length;
  byId('empty').textContent = truncated ? '暂无留存的拦截明细' : '本时段暂无拦截记录';
  byId('loading').hidden = true;
  byId('report').hidden = false;
  syncAnalysis(data, owner, ai);

  // Keep the visible row in place while an owner is reading older events.
  const top = scroll.getBoundingClientRect().top;
  const anchor = scroll.scrollTop > 0 &&
    [...events.children].find(item => item.getBoundingClientRect().bottom > top);
  const before = anchor && anchor.getBoundingClientRect().top;
  events.replaceChildren(...latest.map(row));
  const same = anchor && events.querySelector('[data-event="' + anchor.dataset.event + '"]');
  if (same) scroll.scrollTop += same.getBoundingClientRect().top - before;
}

let period = 24;
let active, timer;
let wasOwner = false;
function clearReport() {
  clearAnalysis();
  byId('report').hidden = true;
  scroll.scrollTop = 0;
  events.replaceChildren();
  byId('synced').removeAttribute('datetime');
  for (const id of ['synced', 'profile', 'total', 'impact', 'advice', 'request', 'traffic', 'egress', 'range', 'empty']) {
    byId(id).textContent = '';
  }
}
function gate(message, hint, retry = true) {
  clearReport();
  byId('view').hidden = true;
  byId('gate').hidden = false;
  byId('message').textContent = message;
  byId('hint').textContent = hint;
  byId('retry').hidden = !retry;
}
function denied(member) {
  if (member) gate('仅店主可查看防护记录', '请在店铺切换为店主账号，再返回这里。');
  else gate(wasOwner ? '店主登录已失效' : '请先登录店主账号',
    '请在同一浏览器登录店铺，再返回这里验证身份。');
}
function stop() {
  clearTimeout(timer);
  active?.abort();
}
async function refresh() {
  stop();
  if (document.hidden) return;
  const controller = active = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
  const selected = period;
  const get = path => fetch('/api/revive/' + path, {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal
  });
  let poll = true;
  try {
    const session = await get('session');
    if (!session.ok) throw session;
    const { user, ai } = await session.json();
    if (controller.signal.aborted) return;
    if (user === null || user?.role === 'member') {
      poll = false;
      return denied(!!user);
    }
    if (user?.role !== 'owner' || !Number.isSafeInteger(user.id) || user.id <= 0) throw Error();
    if (snapshot && snapshot.owner !== user.id) clearReport();
    if (snapshot && snapshot.ai !== (ai === true)) clearAnalysis();
    wasOwner = true;
    if (session.headers.get('X-Revive-Defense') !== '1') {
      return gate('此店铺未接入防护记录', '当前会话无法读取代理记录，请确认服务接入情况。');
    }
    byId('gate').hidden = true;
    byId('view').hidden = false;
    byId('loading').hidden = !byId('report').hidden;
    const reply = await get('defense?hours=' + selected);
    if (!reply.ok) throw reply;
    const data = await reply.json();
    if (controller.signal.aborted) return;
    if (!valid(data, selected)) throw Error();
    render(data, user.id, ai === true);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error.status === 401 || error.status === 403) {
      poll = false;
      denied(error.status === 403);
    } else if (error.status === 404) {
      gate('防护记录不可用', '请确认当前店铺已接入防护记录服务。');
    } else {
      gate('同步中断，正在重试', '暂时无法确认最新记录。请检查网络或服务状态，页面将在 5 秒后重试。');
    }
  } finally {
    if (!controller.signal.aborted && poll) timer = setTimeout(refresh, 5000);
  }
}

for (const button of document.querySelectorAll('[data-hours]')) {
  button.addEventListener('click', () => {
    const hours = Number(button.dataset.hours);
    if (hours === period) return;
    period = hours;
    for (const item of document.querySelectorAll('[data-hours]')) {
      item.setAttribute('aria-pressed', String(item === button));
    }
    clearReport();
    byId('loading').hidden = false;
    refresh();
  });
}
byId('retry').addEventListener('click', refresh);
byId('refresh').addEventListener('click', () => {
  if (snapshot?.stale) clearAnalysis();
  refresh();
});
function hide() {
  stop();
  gate('正在确认店主身份…', '使用当前浏览器中的店铺登录状态。', false);
}
document.addEventListener('visibilitychange', () => document.hidden ? hide() : refresh());
addEventListener('pagehide', hide);
addEventListener('pageshow', event => { if (event.persisted) refresh(); });

// Decorative Revive double helix, independent of the event data.
const helix = byId('helix');
for (let i = -18; i < 75; i++) {
  const angle = i * .105;
  const x = 52 * Math.cos(angle);
  if (i % 2 === 0) {
    const bridge = document.createElementNS(helix.namespaceURI, 'path');
    bridge.setAttribute('d', 'M' + (140 - x) + ' ' + i * 4 + 'h' + 2 * x);
    bridge.setAttribute('stroke', '#6cdedc');
    bridge.setAttribute('stroke-dasharray', '1 4');
    bridge.setAttribute('opacity', '.42');
    helix.append(bridge);
  }
  for (const side of [-1, 1]) {
    const dot = document.createElementNS(helix.namespaceURI, 'circle');
    dot.setAttribute('cx', 140 + x * side);
    dot.setAttribute('cy', i * 4);
    dot.setAttribute('r', 2.6 + side * 1.5 * Math.sin(angle));
    dot.setAttribute('fill', side === 1 ? '#4eeed6' : '#7dafff');
    helix.append(dot);
  }
}
refresh();
