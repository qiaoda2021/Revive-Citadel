'use strict';

const byId = id => document.getElementById(id);
const periods = document.querySelectorAll('[data-hours]');
const list = byId('events');
const categories = { request: '请求拦截', integrity: '响应拦截', limited: '流量限制', failure: '源站故障' };
const reasons = {
  host: ['request', '入口来源未通过验证'],
  path: ['request', '路径未列入清单'],
  method: ['request', '请求方法不允许'],
  format: ['request', '请求格式不支持'],
  changed: ['integrity', '文件与清单不一致'],
  rate: ['limited', '访问过于频繁'],
  busy: ['limited', '代理繁忙，暂缓访问'],
  upstream: ['failure', '未能取得完整原文件'],
  timeout: ['failure', '等待源站超时']
};
const fields = ['passed', ...Object.keys(categories)];
const pad = n => String(n).padStart(2, '0');
function localTime(ms) {
  const d = new Date(ms);
  return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' +
    [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':');
}

// Refuse incomplete snapshots instead of reporting zero incidents.
const timestamp = n => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000;
function valid({ site, routes, mode, hours, now, startedAt, truncated, counts, latest }, period) {
  if (hours !== period || !timestamp(now) || !timestamp(startedAt) ||
      !['local', 'trial'].includes(mode) || typeof truncated !== 'boolean' ||
      !Number.isInteger(routes) || routes < 1 || routes > 48 ||
      typeof site?.origin !== 'string' || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(site.origin) ||
      !fields.every(k => Number.isSafeInteger(counts?.[k]) && counts[k] >= 0)) return false;
  const size = Object.keys(categories).reduce((n, k) => n + counts[k], 0);
  if (!Array.isArray(latest) || latest.length !== Math.min(size, 100)) return false;
  const remaining = { ...counts };
  let previous = Infinity;
  for (const { id, at, kind, reason, status, path, verifiedLater } of latest) {
    if (!Number.isSafeInteger(id) || id < 1 || id >= previous || !timestamp(at) ||
        at < now - hours * 3600000 || at > now || !Number.isInteger(status) || status < 400 || status > 599 ||
        !Object.hasOwn(reasons, reason) || reasons[reason][0] !== kind || --remaining[kind] < 0 ||
        (['integrity','failure'].includes(kind) ? typeof verifiedLater !== 'boolean' || !path : verifiedLater !== undefined) ||
        !(path === null || (typeof path === 'string' && /^\/[A-Za-z0-9._/-]{0,159}$/.test(path)))) return false;
    previous = id;
  }
  return true;
}

function impact({ counts, truncated, latest, mode }) {
  if (mode === 'trial' && counts.integrity && latest[0]?.kind === 'integrity' && latest[0].verifiedLater &&
      !counts.failure && !truncated) return ['改动的页面已拦截，原页面恢复后通过',
    '代理挡住了清单外的请求，也阻止了内容被改写的首页。恢复原文件后，再次访问已通过校验。'];
  if (counts.integrity) return ['部分页面或资源未交付', '返回的文件与批准版本不一致。请对照发布记录核查文件，确认改动可信后再更新清单。'];
  if (counts.failure) return ['部分页面可能无法加载', '代理未取得可用文件。请检查源站是否正常运行，并核对下方路径对应的文件。'];
  if (counts.limited) return ['部分访问被暂缓', '请核对出现限流的时间和访问量。若顾客持续反馈加载失败，请检查代理容量。'];
  if (counts.request) return ['部分请求未到达源站', '请核对入口配置和公开路径清单。若正常链接也被拦截，请先确认链接是否包含查询参数。'];
  if (truncated) return ['当前时段的记录不完整', '请结合源站日志排查顾客反馈，留存记录不能代表整个时段。'];
  if (counts.passed) return ['已记录的访问均通过校验', '代理已核对文件内容。下次发布前，请检查新增路径和变更的文件。'];
  return ['尚未记录到访问', '请通过受保护的入口打开清单内的页面，再回来核对校验结果。'];
}

function row(event) {
  const item = document.createElement('li');
  item.className = 'row';
  item.dataset.event = event.id;
  item.dataset.kind = event.kind;
  function cell(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    item.append(node);
    return node;
  }
  cell('time', localTime(event.at)).dateTime = new Date(event.at).toISOString();
  cell('span', categories[event.kind]);
  const why = cell('b', reasons[event.reason][1]);
  if (event.verifiedLater) {
    const note = document.createElement('em');
    note.textContent = '该路径随后校验通过';
    why.append(note);
  }
  cell('code', event.path ?? '未记录路径');
  cell('small', 'HTTP ' + event.status);
  return item;
}

function render(data) {
  const { site, mode, routes, now, startedAt, counts, latest, truncated } = data;
  byId('origin').textContent = site.origin;
  byId('mode').textContent = mode === 'trial' ? '隔离演练' : '本机代理';
  byId('mode').classList.toggle('trial', mode === 'trial');
  byId('trial').hidden = mode !== 'trial';
  byId('scope').textContent = '静态站 · ' + routes + ' 条公开路径';
  byId('synced').textContent = localTime(now) + ' 更新';
  byId('synced').dateTime = new Date(now).toISOString();
  byId('started').textContent = '仅统计本次运行 · ' + localTime(startedAt) + ' 启动';
  [byId('impact').textContent, byId('advice').textContent] = impact(data);
  byId('partial').hidden = !truncated;
  for (const key of fields) byId(key).textContent = counts[key].toLocaleString('zh-CN');
  const blocked = counts.request + counts.integrity + counts.limited;
  byId('blocked').textContent = blocked.toLocaleString('zh-CN');
  byId('range').textContent = latest.length ? '最近 ' + latest.length + ' 条 · 由新到旧' : '';
  byId('empty').hidden = !!latest.length;
  byId('empty').textContent = truncated ? '暂无留存的拦截或故障记录' : '本时段暂无拦截或故障记录';

  const scroll = byId('scroll');
  // Preserve the first visible row when new records arrive during reading.
  const anchor = scroll.scrollTop && [...list.children].find(el =>
    el.getBoundingClientRect().bottom > scroll.getBoundingClientRect().top);
  const before = anchor && anchor.getBoundingClientRect().top;
  list.replaceChildren(...latest.map(row));
  const same = anchor && list.querySelector('[data-event="' + anchor.dataset.event + '"]');
  if (same) scroll.scrollTop += same.getBoundingClientRect().top - before;

  const entering = !byId('gate').hidden;
  byId('gate').hidden = true;
  byId('view').hidden = byId('report').hidden = byId('mode').hidden = byId('logout').hidden = false;
  byId('connection').textContent = '';
  if (entering) byId('heading').focus();
}

let code = '', period = 24, timer, active;
function stop() {
  clearTimeout(timer);
  active?.abort();
  active = undefined;
  byId('refresh').removeAttribute('aria-busy');
  byId('code').disabled = byId('unlock').disabled = false;
}
function clearReport() {
  byId('report').hidden = true;
  list.replaceChildren();
  byId('synced').removeAttribute('datetime');
  for (const key of [...fields, 'blocked', 'scope', 'synced', 'started', 'impact', 'advice', 'range', 'empty'])
    byId(key).textContent = '';
}
function select(hours) {
  period = hours;
  for (const button of periods) button.setAttribute('aria-pressed', String(Number(button.dataset.hours) === hours));
}
function lock(message) {
  stop();
  code = byId('code').value = '';
  select(24);
  clearReport();
  byId('origin').textContent = byId('mode').textContent = byId('connection').textContent = '';
  byId('trial').hidden = true;
  byId('view').hidden = byId('mode').hidden = byId('logout').hidden = true;
  byId('gate').hidden = false;
  byId('message').textContent = message;
  byId('code').focus();
}
async function refresh() {
  stop();
  if (!code || document.hidden) return;
  const controller = active = new AbortController();
  const hours = period;
  byId('refresh').setAttribute('aria-busy', 'true');
  byId('code').disabled = byId('unlock').disabled = true;
  try {
    const reply = await fetch('/api/revive/site?hours=' + hours, {
      mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + code },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    });
    if (controller !== active) return;
    if (reply.status === 401 || reply.status === 403)
      return lock('访问码无效或已过期。请使用当前代理启动窗口中的访问码。');
    if (reply.status !== 200 || !/^application\/json(?:;|$)/i.test(reply.headers.get('content-type'))) throw Error();
    const data = await reply.json();
    if (controller !== active) return;
    if (!valid(data, hours)) throw Error();
    render(data);
  } catch {
    if (controller !== active) return;
    if (!byId('gate').hidden) return lock('暂时无法解锁。请确认代理正在运行，稍后再试。');
    clearReport();
    byId('connection').textContent = '同步中断，暂时无法确认最新记录。5 秒后自动重试。';
  } finally {
    if (controller === active) {
      stop();
      timer = setTimeout(refresh, 5000);
    }
  }
}

function unlock() {
  const value = byId('code').value.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return lock('请粘贴完整的 43 位访问码。');
  code = value;
  byId('code').value = byId('message').textContent = '';
  refresh();
}
byId('unlock').addEventListener('click', unlock);
byId('code').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) unlock();
});
byId('logout').addEventListener('click', () => lock(''));
byId('refresh').addEventListener('click', refresh);
for (const button of periods) button.addEventListener('click', () => {
  const hours = Number(button.dataset.hours);
  if (hours === period) return;
  select(hours);
  clearReport();
  byId('connection').textContent = '正在读取所选时段…';
  refresh();
});
document.addEventListener('visibilitychange', () => document.hidden ? stop() : refresh());
window.addEventListener('pagehide', () => lock(''));
