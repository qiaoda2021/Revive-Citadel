'use strict';

const byId = id => document.getElementById(id);
const visible = (id, show) => { byId(id).hidden = !show; };
const text = (id, value) => { byId(id).textContent = value; };
const steps = [...document.querySelectorAll('#steps li')];
const names = steps.map(step => step.querySelector('span').textContent);
const next = byId('next');
const file = byId('receipt');
const resetDialog = byId('reset-dialog');
const sessionKey = 'revive.center.session';
const pendingLabels = {
  add: '正在添加店铺', verify: '正在验证所有权', renew: '正在生成新记录',
  cancelRenew: '正在返回撤回收据核验',
  build: '正在生成安装包', install: '正在连接代理', check: '正在核对环境',
  observe: '正在验证业务规则', approve: '正在记录批准', activate: '正在核验防护状态',
  approveIngress: '正在签发切流批准', reapproveIngress: '正在重新签发切流批准', withdrawn: '正在核对撤回结果',
  reapprove: '正在生成新批准文件', probe: '正在测试拦截', trial: '正在核对交易和重复提交结果',
  reset: '正在重置接入进度'
};
let state, busy = false, expiryTimer;

function message(value = '') {
  text('error', value);
  visible('error', !!value);
  if (value) byId('error').scrollIntoView({ block: 'nearest' });
}

function clearShop() {
  showReport();
  storeLinks();
  file.value = '';
  byId('add-form').reset();
  for (const id of ['challenge-host', 'challenge-value', 'digest', 'site-id', 'store-address', 'store-name',
    'kit-file', 'checks', 'rules', 'activation-checks', 'error', 'status', 'expires', 'approval-expiry',
    'outcome', 'outcome-detail', 'blocked', 'dna-summary', 'relay-command', 'deploy-command', 'withdraw-command',
    'doctor-command', 'inspect-command', 'install-command', 'activate-command', 'verify-command']) text(id, '');
}

function gate(locked) {
  state = null;
  if (typeof dnaWorkspace !== 'undefined') dnaWorkspace.clear();
  storeLinks();
  clearTimeout(expiryTimer);
  resetDialog.close();
  file.value = '';
  if (locked) {
    sessionStorage.removeItem(sessionKey);
    clearShop();
  }
  resetKitCheck();
  visible('wizard', false);
  visible('reset', false);
  visible('gate', true);
  text('gate-title', locked ? '请从启动器打开接入中心' : '暂时无法读取接入进度');
  text('gate-hint', locked ? '请重新运行本机启动器，并在接入期间保留启动器窗口。'
    : '请确认本机启动器仍在运行，再重新读取。');
  visible('retry', !locked);
}

async function request(path, payload, token) {
  const headers = {};
  if (path !== 'unlock') {
    const session = sessionStorage.getItem(sessionKey);
    if (session) headers['X-Revive-Session'] = session;
  }
  if (['kit', 'approval', 'guide'].includes(path)) {
    headers['X-Revive-Site'] = state.id;
    headers['X-Revive-Revision'] = String(state.revision);
  }
  if (payload) headers['Content-Type'] = 'application/json';
  if (token) headers['X-Revive-Token'] = token;
  return fetch('/api/' + path, {
    method: payload ? 'POST' : 'GET', credentials: 'omit', mode: 'same-origin',
    headers, body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(90000)
  });
}

async function start() {
  // A one-use ticket is only read from the fragment. Clear it before any API call.
  const hash = location.hash;
  if (hash) history.replaceState(null, '', '/');
  byId('retry').disabled = true;
  try {
    if (/^#[A-Za-z0-9_-]{43}$/.test(hash)) {
      sessionStorage.removeItem(sessionKey);
      const unlock = await request('unlock', { ticket: hash.slice(1) });
      if (!unlock.ok) return gate(unlock.status === 401 || unlock.status === 403);
      const { session } = await unlock.json();
      if (typeof session !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(session)) return gate(true);
      sessionStorage.setItem(sessionKey, session);
    }
    const response = await request('state');
    if (!response.ok) return gate(response.status === 401 || response.status === 403);
    render(await response.json(), true);
  } catch {
    gate(false);
  } finally {
    byId('retry').disabled = false;
  }
}

function setButton(action, label, disabled = false) {
  next.hidden = !action;
  next.dataset.action = action;
  next.textContent = label;
  next.disabled = disabled;
}

function modeLabel(demo) {
  text('mode-label', demo ? '本机演练' : '自有服务器');
  byId('mode-label').classList.toggle('live', !demo);
}

// A local preflight never submits the form or takes ownership of the wizard.
// Discard late replies after changing modes, moving on or starting over.
let kitRun = 0;
function resetKitCheck() {
  kitRun++;
  byId('kit-check').disabled = false;
  byId('kit-check-status').className = '';
  text('kit-check-status', '');
  visible('kit-check-details', false);
  byId('kit-check-details').open = false;
  text('kit-check-list', '');
}

async function checkKit() {
  const button = byId('kit-check');
  if (busy || button.disabled || state?.step !== 1 || !byId('server').checked) return;
  resetKitCheck();
  const run = kitRun;
  button.disabled = true;
  const status = byId('kit-check-status');
  status.textContent = '正在本机试打包…';
  try {
    const response = await request('kit-check', {}, state.token);
    if (run !== kitRun) return;
    if (response.status === 401 || response.status === 403) return gate(true);
    if (response.status === 409) {
      status.className = 'fail';
      status.textContent = '请刷新页面，核对当前接入步骤后再试。';
      return;
    }
    if (!response.ok) throw Error();
    const { ok, checks } = await response.json();
    if (run !== kitRun) return;
    if (!Array.isArray(checks) || !checks.length || checks.length > 32 ||
        !checks.every(c => typeof c?.passed === 'boolean' && typeof c.title === 'string' &&
          c.title.length <= 80 && typeof c.detail === 'string' && c.detail.length <= 240) ||
        ok !== checks.every(c => c.passed)) throw Error();
    list('kit-check-list', checks.map(({ title, detail, passed }) => ({ title, detail, passed })));
    status.className = ok ? 'pass' : 'fail';
    status.textContent = ok ? '本机试打包通过。安装前还需单独检查服务器环境。'
      : '有 ' + checks.filter(c => !c.passed).length + ' 项待处理。请按下方提示修复后重试。';
    byId('kit-check-details').open = !ok;
    visible('kit-check-details', true);
  } catch {
    if (run !== kitRun) return;
    status.className = 'fail';
    status.textContent = '无法完成本机检查，请保留启动器窗口并重试。';
  } finally {
    if (run === kitRun) button.disabled = false;
  }
}

function selectMode() {
  resetKitCheck();
  const demo = byId('demo').checked;
  modeLabel(demo);
  visible('demo-store', demo);
  visible('server-fields', !demo);
  for (const field of ['name', 'origin']) byId(field).disabled = demo;
  text('safety', demo ? '演练不会影响真实店铺' : '下一步验证域名所有权');
  setButton('add', demo ? '添加演练店铺' : '添加店铺');
  message();
}

function showProgress() {
  text('counter', state.active ? '已完成' : state.step + ' / 6');
  steps.forEach((item, i) => {
    const done = state.active || i + 1 < state.step;
    item.classList.toggle('done', done);
    if (!done && state.step === i + 1) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
    item.querySelector('b').textContent = done ? '✓' : String(i + 1);
  });
  text('step-title', state.withdrawn ? '已撤回接流' : state.active ? '接入完成' : names[state.step - 1]);
  for (const panel of document.querySelectorAll('[data-step]'))
    panel.hidden = Number(panel.dataset.step) !== state.step;
}

const date = value => new Date(value).toLocaleString('zh-CN', { hour12: false });
function showExpiry() {
  clearTimeout(expiryTimer);
  visible('renewal', false);
  visible('cancel-renew', state?.step === 2 && state.mode === 'server' && state.managed && state.approved && !state.active);
  if (!state || state.mode !== 'server' || state.active || state.step < 2) return;
  const { step, challenge, verifiedUntil, approval } = state;
  const now = Date.now();
  const verifying = step === 2;
  const dnsExpiry = verifying ? challenge?.expires : verifiedUntil;
  const expired = Number.isFinite(dnsExpiry) && dnsExpiry <= now;
  if (expired) {
    visible('renewal', true);
    text('renew', verifying ? '重新生成验证记录' : '重新验证域名');
    text('renew-hint', verifying ? '验证记录已过期，请重新生成并更新 DNS。'
      : '域名验证已超过 7 天。重新验证后可恢复到这一步，已有安装包会保留。');
    const canWithdraw = step === 6 && state.managed && state.approved;
    document.querySelector('[data-step="' + step + '"]').hidden = !canWithdraw;
    visible('server-activation', false);
    visible('upload', canWithdraw);
    visible('relay', false);
    file.value = '';
    text('intro', '请先更新店铺域名的所有权证明。');
    text('safety', '无需重新开始');
    if (canWithdraw) text('file-label', '仍可导入本站撤回收据 withdrawn.json');
    setButton(canWithdraw ? 'withdrawn' : '', canWithdraw ? '核验撤回收据' : '');
    return;
  }
  if (verifying) {
    text('expires', Number.isFinite(dnsExpiry) ? '有效期至 ' + date(dnsExpiry) : '');
    setButton('verify', '验证 DNS 记录');
  }
  const deadlines = [dnsExpiry];
  if (step === 6 && state.approved && approval) {
    const expires = approval.expires;
    const stale = Number.isFinite(expires) && expires <= now;
    text('approval-expiry', stale ? '批准文件已过期。请重新批准，下载新文件并按说明再次验证。'
      : Number.isFinite(expires) ? '批准有效期至 ' + date(expires) : '批准有效期为 24 小时。');
    visible('approval-link', !stale);
    visible('activation-instructions', !stale);
    visible('upload', !stale || state.managed);
    visible('relay', !stale && state.kit.guided);
    if (stale) {
      file.value = '';
      if (state.managed) text('file-label', '仍可导入本站撤回收据 withdrawn.json');
      setButton(state.managed ? 'withdrawn' : '', state.managed ? '核验撤回收据' : '');
      text('safety', '已运行的服务无需重复启用');
    }
    deadlines.push(expires);
  }
  const soonest = Math.min(...deadlines.filter(t => Number.isFinite(t) && t > now));
  if (Number.isFinite(soonest)) expiryTimer = setTimeout(showExpiry, Math.min(soonest - now + 50, 3600000));
}

function list(id, items) {
  const rows = (items || []).map(({ title, detail, scope, passed }) => {
    const row = document.createElement('div');
    row.className = passed ? 'result pass' : 'result fail';
    const heading = document.createElement('strong');
    heading.textContent = title;
    const status = document.createElement('span');
    status.textContent = passed ? '已通过' : '待处理';
    const description = document.createElement('p');
    description.textContent = detail;
    row.append(heading, status, description);
    if (scope) {
      const note = document.createElement('small');
      note.textContent = scope;
      row.append(note);
    }
    return row;
  });
  byId(id).replaceChildren(...rows);
}

function storeLinks(origin) {
  visible('console-hint', false);
  for (const id of ['store-link', 'console-link']) byId(id).removeAttribute('href');
  if (!origin || !URL.canParse(origin)) return;
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.port) return;
  byId('store-link').href = origin + '/revive';
  byId('console-link').href = origin + '/revive/security/';
  visible('console-hint', true);
}

function showReport(events, trial) {
  const result = byId('trial-result');
  result.replaceChildren();
  visible('demo-report', !!events);
  visible('events', !!events);
  byId('success').classList.toggle('demo', !!events);
  text('blocked', events?.blocked ?? '');
  text('probe-detail', events ? date(events.at) + ' · HTTP ' + events.status : '');
  visible('trial-intro', !trial);
  visible('trial-state', !!trial);
  visible('trial-result', !!trial);
  text('trial-state', '');
  if (!trial) return;
  const actions = [
    ['order', '重复下单', '仍只有 1 笔订单'],
    ['return', '重复申请退货', '原申请仍待处理'],
    ['decision', '重复同意退货', '只补回 1 件']
  ];
  const confirmed = trial.ok === true && typeof trial.product === 'string' && !!trial.product.trim() &&
    Number.isSafeInteger(trial.paidCents) && trial.paidCents > 0 &&
    Number.isSafeInteger(trial.currentCents) && trial.currentCents > trial.paidCents &&
    Number.isSafeInteger(trial.blockedBefore) && trial.blockedBefore >= 0 &&
    trial.blockedBefore === trial.blockedAfter && Array.isArray(trial.stock) && trial.stock.length === 3 &&
    trial.stock.every(n => Number.isSafeInteger(n) && n >= 0) && trial.stock[0] === trial.stock[2] &&
    trial.stock[0] === trial.stock[1] + 1 && actions.every(([key]) => {
      const result = trial.duplicates?.[key];
      return result?.status === 409 && result.stock === trial.stock[key === 'decision' ? 2 : 1];
    });
  text('trial-state', confirmed ? '验证通过' : '未能确认');
  byId('trial-state').classList.toggle('uncertain', !confirmed);
  if (!confirmed) {
    text('trial-result', '未能核实全部交易和重复提交结果。订单可能已提交，本轮不会再次下单。如需重试，请点“重新开始”创建新的演练店铺。');
    return;
  }
  const amount = cents => '¥' + (cents / 100).toFixed(2);
  const summary = document.createElement('p');
  summary.textContent = trial.product + '已退货，调价未影响成交价。访客和其他顾客看不到该订单和收藏。';
  const metrics = document.createElement('dl');
  for (const [label, value] of [['订单成交价', amount(trial.paidCents)], ['商品现价', amount(trial.currentCents)],
    ['库存变化', trial.stock.join(' → ')]]) {
    const group = document.createElement('div');
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    group.append(term, detail);
    metrics.append(group);
  }
  const heading = document.createElement('h3');
  heading.textContent = '重复提交保护';
  const checks = document.createElement('ul');
  checks.className = 'trial-repeats';
  for (const [key, label, outcome] of actions) {
    const { status, stock } = trial.duplicates[key];
    const row = document.createElement('li');
    const name = document.createElement('strong');
    const detail = document.createElement('p');
    const code = document.createElement('span');
    name.textContent = label;
    detail.textContent = outcome + '，库存 ' + stock + ' 件';
    code.textContent = 'HTTP ' + status;
    row.append(name, detail, code);
    checks.append(row);
  }
  const note = document.createElement('p');
  note.textContent = '商城拒绝了 3 次重复提交。交易期间网关未新增拦截（' +
    trial.blockedBefore + ' → ' + trial.blockedAfter + ' 次）。';
  result.append(summary, metrics, heading, checks, note);
}

function showActivation(demo) {
  const { active, approved, events } = state;
  const ready = approved && (demo || !!state.approval);
  visible('demo-activation', !active && demo && ready);
  visible('server-activation', !active && !demo && ready);
  visible('success', active);
  visible('manual-actions', !state.managed);
  visible('deploy-actions', state.managed);
  visible('withdraw-actions', approved && state.managed);
  visible('withdraw-result', state.withdrawn);
  byId('withdraw-actions').open = false;
  byId('reapprove').dataset.action = state.managed ? 'reapproveIngress' : 'reapprove';
  byId('reapprove').textContent = state.managed ? '重新批准安装和切流' : '重新批准并生成文件';
  storeLinks(active && !demo && state.verified && approved && !state.withdrawn ? state.origin : null);
  list('activation-checks', !demo && active ? state.activationChecks : []);
  if (active && demo) showReport(events, state.trial);
  else showReport();
  if (state.withdrawn) {
    list('activation-checks', state.withdrawalChecks);
    text('intro', '已核对撤回收据，请确认备用入口或维护页面符合预期。');
    text('safety', '批准后仍须管理员确认');
    setButton('reapproveIngress', '重新批准安装和切流');
    return;
  }
  if (active) {
    const finished = demo && events?.blocked >= 4;
    text('intro', demo ? '用无效查询、正常交易和重复提交，检查防护效果。'
      : '本次启用收据已通过核验。' + (state.checkedAt ? '核验时间为 ' + date(state.checkedAt) + '。' : ''));
    text('outcome', demo ? '演练防护已开启' : '服务器启用收据已通过核验');
    text('outcome-detail', demo ? '只使用本机虚构数据，不影响真实店铺。'
      : '这里显示服务器提交的检查结果。请在服务器上继续监测访问、错误率和订单状态。关闭向导不会停用服务。');
    text('safety', demo ? (finished ? '本轮 4 次拦截测试已完成' : '每轮最多测试 4 次拦截') : '重新开始不会停用服务器防护');
    if (state.managed) setButton('withdrawn', '核验撤回收据');
    else setButton(demo && !finished ? 'probe' : '', '再测一次拦截');
    return;
  }
  if (!ready) {
    text('intro', '未找到有效的批准记录，请先核对接入进度。');
    setButton('', '');
    return;
  }
  text('intro', demo ? '业务规则已确认。准备好后，开启本机演练防护。'
    : state.kit.guided ? '业务规则已批准。请在服务器完成接流验证，再导入启用收据。'
    : '请在旧版安装包的原解包目录中按手动流程操作，再导入启用收据。');
  text('safety', demo ? '仅在本机生效' : '核验收据后才会显示已开启');
  setButton('activate', demo ? '开启演练防护' : state.managed ? '核验收据' : '核验启用收据');
}

function handoff(upload) {
  const { step, managed, active, id, revision } = state;
  const guided = state.kit?.guided;
  visible('relay', upload && guided);
  byId('relay').open = false;
  const actions = ['doctor', 'inspect', 'install', 'activate', 'verify'];
  for (const action of actions) text(action + '-command', '');
  for (const field of ['deploy-command', 'withdraw-command', 'relay-command']) text(field, '');
  if (!upload) return;
  const confirmed = ' --confirm-' + id;
  const run = '/opt/revive/node /root/revive-kit-' + id + '/connect.mjs ';
  if (!guided) {
    for (const action of ['inspect', 'install', 'activate', 'verify'])
      text(action + '-command', 'sudo /opt/revive/node connect.mjs ' + action);
    return;
  }
  for (const action of actions) text(action + '-command', 'sudo ' + run + action);
  text('deploy-command', 'sudo ' + run + 'deploy' + confirmed);
  text('withdraw-command', 'sudo ' + run + 'withdraw' + confirmed);
  const op = step === 3 ? 'doctor' : active ? 'withdraw' + confirmed : managed ? 'deploy' + confirmed : 'verify';
  const remote = 'sudo -n ' + run + op + ' --report';
  const ssh = 'ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes revive-' + id + ' "' + remote + '"';
  const receiver = 'Revive_Defense/onboarding/center/receive.mjs ' + location.port + ' ' + id + ' ' + revision;
  const check = receiver + ' --check ' + op.split(' ')[0];
  text('relay-shell', state.windows ? 'Windows PowerShell' : 'Bash');
  text('relay-command', state.windows ?
    '& { $ErrorActionPreference="Stop"; $node="$HOME\\revive-tools\\node-v24.22.1-win-x64\\node.exe"; ' +
      'if (Test-Path -LiteralPath ".\\runtime\\node.exe" -PathType Leaf) { $node=".\\runtime\\node.exe" }; ' +
    'if (!(Test-Path -LiteralPath $node -PathType Leaf)) { $node=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }; ' +
    '& $node ' + check + '; if ($LASTEXITCODE -ne 0) { return }; ' + ssh + ' | & $node ' + receiver + ' }' :
    'node ' + check + ' && ' + ssh + ' | node ' + receiver);
  byId('relay').querySelector('summary').textContent = active ? '通过 SSH 撤回并自动回传' :
    step === 3 ? '通过 SSH 预检并自动回传' : managed ? '通过 SSH 安装、切流并自动回传' : '通过 SSH 验证并自动回传';
}

// Poll only local wizard state. Never issue a store operation or remote retry.
let refreshing = false;
setInterval(async () => {
  const previous = state;
  if (!state || busy || refreshing || document.hidden || state.mode !== 'server' ||
      !state.kit || ![3, 6].includes(state.step)) return;
  refreshing = true;
  try {
    const response = await request('state');
    if (previous !== state || busy) return;
    if ([401, 403].includes(response.status)) return gate(true);
    if (!response.ok) return gate(false);
    const updated = await response.json();
    if (previous !== state || busy || updated.revision === state.revision) return;
    if (updated.id === state.id && updated.revision === state.revision + 1 &&
        (state.step === 3 && updated.step === 4 ||
        state.step === 6 && (updated.active !== state.active || updated.withdrawn && !state.withdrawn))) {
      render(updated);
      text('status', '本站收据已核对，接入进度已更新。');
    } else {
      handoff(false);
      storeLinks();
      for (const section of ['withdraw-actions', 'activation-instructions', 'upload', 'kit-commands']) visible(section, false);
      clearTimeout(expiryTimer);
      message('站点或接入进度已变化，请刷新并核对当前步骤，勿使用之前复制的命令。');
    }
  } catch { if (state === previous && !busy) gate(false); }
  finally { refreshing = false; }
}, 3000);

function render(data, initial = false) {
  if (!Number.isInteger(data?.step) || data.step < 1 || data.step > 6 ||
      !['demo', 'server'].includes(data.mode) || !Number.isSafeInteger(data.revision) || !data.token)
    throw Error('Invalid state');
  const previous = state;
  state = data;
  clearTimeout(expiryTimer);
  const { step, mode, challenge, kit, checks, dna } = state;
  const demo = mode === 'demo';
  visible('gate', false);
  // Receipts can still arrive while the owner is reviewing a local archive.
  const inWizard = byId('dna-workspace').hidden;
  visible('wizard', inWizard);
  visible('reset', inWizard);
  if (typeof dnaWorkspace !== 'undefined') {
    visible('dna-open', inWizard);
    visible('dna-shortcut', true);
  }
  visible('current-store', step !== 1);
  visible('site-id-line', step > 1 && !demo);
  text('site-id', demo ? '' : state.id);
  text('store-name', state.name || (demo ? '纸鹤文具店' : ''));
  text('store-address', demo ? '本机临时店铺' : state.origin);
  text('status', '');
  text('safety', demo ? '仅在本机演练' : '');
  message();
  modeLabel(demo);
  showProgress();
  file.value = '';
  const upload = !demo && ((step === 3 && !!kit) ||
    (step === 6 && state.approved && !!state.approval && (!state.active || state.managed)));
  handoff(upload);
  visible('upload', upload);
  if (upload) text('file-label', step === 3 ? (kit.guided ? '选择预检 ready.json 或安装 receipt.json' : '选择安装收据 receipt.json') :
    state.active ? '如已撤回，可选择 withdrawn.json' :
      state.managed ? '选择 active.json，已撤回时选择 withdrawn.json' : '选择启用收据 active.json');
  switch (step) {
    case 1:
      if (initial || previous?.step !== 1) {
        clearShop();
        byId(mode).checked = true;
      }
      text('intro', '第一次使用？先用示例店铺走一遍接入流程。');
      selectMode();
      break;
    case 2:
      text('intro', demo ? '先确认你接入的是这家演练店铺。' : '用一条 DNS 记录证明你能管理这个域名。无需更改网站指向。');
      visible('demo-proof', demo);
      visible('dns', !demo);
      text('challenge-host', challenge?.host || '');
      text('challenge-value', challenge?.value || '');
      if (demo) setButton('verify', '验证本机店铺');
      break;
    case 3:
      text('intro', demo ? '把真实的防护代理放在演练店铺前，检查它收到的访问请求。'
        : '为已验证的店铺准备专属安装包。生成安装包不会自动登录服务器。');
      visible('demo-install', demo);
      visible('kit-info', !demo);
      visible('kit', !demo && !!kit);
      visible('kit-commands', !demo && !!kit);
      visible('guided-kit', kit?.guided);
      visible('legacy-kit', kit && !kit.guided);
      byId('manual-kit').open = !!kit && !kit.guided;
      text('receipt-heading', kit?.guided ? '3　核对预检或安装收据' : '核对安装收据');
      text('kit-file', kit?.file || '');
      text('digest', kit?.sha256 || '');
      if (demo) setButton('install', '启动本机代理');
      else if (!kit) setButton('build', '生成安装包');
      else setButton('install', '核验收据');
      break;
    case 4:
      text('intro', demo ? '确认本机代理和示例店铺已准备就绪。' : state.managed ? '这是停店前的只读预检。写入锁和数据完整性将在管理员安装时复查。' : '请核对安装收据中的环境检查结果。');
      list('checks', checks);
      text('check-hint', checks?.some(row => !row.passed) ? '请处理未通过的项目，再重新检查。'
        : '检查通过后，可继续验证店铺的业务规则。');
      setButton('check', checks?.some(row => !row.passed) ? '重新检测' : demo ? '检测环境' : '确认检查结果');
      break;
    case 5:
      text('intro', '在隔离环境中用虚构数据验证订单、调价、库存、管理权限和收藏规则。');
      visible('dna-intro', !dna);
      visible('dna-result', !!dna);
      list('rules', dna?.rules);
      if (dna) {
        const okay = dna.ok && dna.rules.length > 0 && dna.rules.every(row => row.passed);
        text('dna-summary', '隔离验证 · ' + dna.rules.length + ' 条规则，' + dna.checks + ' 项检查');
        text('approve-note', okay ? (demo ? '确认后进入最后一步，防护不会自动开启。'
          : '店主批准后会生成有效期为 24 小时的批准文件。管理员执行启用命令后，服务会开机自启。接入真实流量前请另行验证店铺。')
          : '仍有规则待处理，全部通过后才能批准。');
        if (okay && state.managed) {
          text('approve-note', '批准后 24 小时内，管理员可在维护窗口安装和启动双服务，并切换本站 Revive 流量。请先核对域名、备份和维护安排。');
          setButton('approveIngress', '批准安装和切流');
        } else if (okay) setButton('approve', '确认并批准');
        else setButton('observe', '重新验证规则');
      } else setButton('observe', '建立 SiteDNA');
      text('safety', '不读取真实订单');
      break;
    case 6:
      showActivation(demo);
      break;
  }
  showExpiry();
  if (!initial && inWizard) {
    byId('step-title').focus({ preventScroll: true });
    if (previous?.step !== step || !previous?.active) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }
}

function serverInput() {
  const name = byId('name').value.trim();
  const host = byId('origin').value.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  if (!name) {
    byId('name').focus();
    return message('请先填写店铺名称。');
  }
  if (host.length > 243 || !/\.[a-z]{2,63}$/.test(host) ||
      !host.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ||
      /(^|\.)(test|example|invalid|localhost|onion|local|internal|lan|home\.arpa|example\.(com|net|org))$/.test(host)) {
    byId('origin').focus();
    return message('请输入由你管理的 HTTPS 域名。不能使用 IP 地址、保留域名、端口或页面路径。');
  }
  return { mode: 'server', name, origin: 'https://' + host };
}

function setBusy(value, label = '') {
  busy = value;
  if (value && state?.step === 1) resetKitCheck();
  byId('panel').inert = value;
  byId('reset').disabled = value;
  byId('dna-open').disabled = value;
  if (value) {
    message();
    text('status', label + '…');
    byId('wizard').setAttribute('aria-busy', 'true');
  } else {
    byId('wizard').removeAttribute('aria-busy');
    text('status', '');
  }
}

async function download(type) {
  if (busy || !state || !['kit', 'approval', 'guide'].includes(type)) return;
  const name = type === 'kit' ? state.kit?.file :
    type === 'guide' ? 'revive-' + state.id + '.md' : 'approval.json';
  if (!name) return;
  setBusy(true, '正在准备下载');
  try {
    const response = await request(type);
    if (response.status === 401 || response.status === 403) return gate(true);
    if (response.status === 409) return message('接入进度已变化，请刷新，核对当前店铺后再下载。');
    if (!response.ok || !/^application\/octet-stream(?:;|$)/i.test(response.headers.get('content-type')))
      throw Error('Download unavailable');
    const blob = await response.blob();
    if (!blob.size) throw Error('Empty download');
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    try {
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    setBusy(false);
    text('status', '已发起下载，请在浏览器中确认文件已保存。');
  } catch {
    message('无法下载文件。请刷新核对进度，并确认启动器窗口仍在运行。');
  } finally {
    if (busy) setBusy(false);
  }
}

async function perform(action) {
  if (!state || busy || !Object.hasOwn(pendingLabels, action)) return;
  let fields = {};
  const demo = state.mode === 'demo';
  if (action === 'add') {
    fields = byId('demo').checked ? { mode: 'demo', name: '纸鹤文具店', origin: '' } : serverInput();
    if (!fields) return;
  }
  const needsFile = !demo && ['install', 'activate', 'withdrawn'].includes(action);
  const receipt = needsFile && file.files[0];
  if (needsFile && (!receipt || !receipt.size || receipt.size > 32768 || !/\.json$/i.test(receipt.name)))
    return message('请选择本次生成的 JSON 收据文件，大小不超过 32 KB。');
  setBusy(true, pendingLabels[action]);
  try {
    if (receipt) fields.receipt = await receipt.text();
    const response = await request('action', { action, revision: state.revision, ...fields }, state.token);
    if (response.status === 401 || response.status === 403) return gate(true);
    const result = await response.json();
    setBusy(false);
    if (result.state) render(result.state, action === 'reset' && response.ok);
    if (!response.ok || !result.state) {
      const error = typeof result.error === 'string' && result.error.length <= 240
        ? result.error : '操作未完成，请刷新后确认当前进度。';
      message(error);
    } else if (action === 'probe') {
      text('status', '本机测试已完成，计数已更新。');
    } else if (action === 'trial') {
      byId('trial-result').focus();
    } else if (['reapprove', 'reapproveIngress'].includes(action)) {
      text('status', '已重新批准。请下载最新版 approval.json，再生成对应的启用收据。');
    }
  } catch {
    message('未能确认操作结果。请保留启动器窗口，刷新查看进度，避免重复操作。');
  } finally {
    if (busy) setBusy(false);
  }
}

async function copyValue(id) {
  const value = byId(id).textContent;
  if (!value || busy) return;
  try {
    await navigator.clipboard.writeText(value);
    text('status', '已复制到剪贴板。');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(byId(id));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    text('status', '请手动复制已选中的内容。');
  }
}

byId('kit-check').addEventListener('click', checkKit);
byId('add-form').addEventListener('change', event => {
  if (event.target.name === 'mode') selectMode();
});
byId('add-form').addEventListener('submit', event => {
  event.preventDefault();
  perform('add');
});
byId('panel').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.dataset.copy) copyValue(button.dataset.copy);
  else if (button?.dataset.download) download(button.dataset.download);
  else if (button?.dataset.action) perform(button.dataset.action);
});
byId('reset').addEventListener('click', () => {
  text('reset-warning', state.mode === 'demo'
    ? '将清除本机接入进度和本次演练记录。'
    : '本机的进度、安装包副本和签名私钥将清除，之后无法为当前站点重新批准。请先确认管理员已保留原安装包。此操作不会停用服务，也不会撤回已下载的批准文件。');
  resetDialog.showModal();
});
byId('cancel-reset').addEventListener('click', () => resetDialog.close());
byId('confirm-reset').addEventListener('click', () => {
  resetDialog.close();
  perform('reset');
});
byId('retry').addEventListener('click', start);
start();
