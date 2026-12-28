'use strict';

// Independent from the install wizard: all requests go to this local center.
// Origins and paths in the manifest are labels, never navigation targets.
(() => {
  const el = key => document.getElementById('sites-' + key);
  const write = (key, value) => { el(key).textContent = value; };
  const dialog = el('dialog');
  const access = { public: '公开', member: '仅会员', owner: '仅站主' };
  let generation = 0, samples, manifest, openedAt;
  class InputProblem extends Error {}

  function resetTrial() {
    el('result').hidden = true;
    write('result', '');
  }

  function resetSite() {
    manifest = null;
    el('detail').hidden = true;
    el('intro').hidden = false;
    el('json').open = false;
    el('role').value = 'guest';
    for (const kind of ['static', 'node']) el(kind).setAttribute('aria-pressed', 'false');
    for (const key of ['site', 'summary', 'rules', 'route', 'changes', 'manifest', 'next']) write(key, '');
    resetTrial();
  }

  function clear() {
    generation++;
    openedAt = null;
    samples = null;
    el('body').inert = false;
    el('file').value = el('baseline').value = '';
    el('static').disabled = el('node').disabled = true;
    el('guide').open = false;
    el('error').hidden = true;
    write('error', '');
    write('status', '');
    resetSite();
  }

  function close() {
    clear();
    dialog.close();
  }

  // A receipt can advance an existing server setup while the dialog is open.
  // Discard pending results on navigation, changed progress or a locked wizard.
  const wizard = byId('wizard');
  const available = () => !!state && !wizard.hidden;
  function syncWizard() {
    el('open').hidden = !available();
    el('open').disabled = busy;
    if (dialog.open && (!available() || busy || openedAt !== state)) close();
  }
  const watcher = new MutationObserver(syncWizard);
  watcher.observe(wizard, { attributes: true, attributeFilter: ['hidden', 'aria-busy'] });
  watcher.observe(byId('step-title'), { childList: true });
  dialog.addEventListener('close', () => {
    if (!dialog.open) clear();
  });
  el('close').onclick = close;

  async function run(task) {
    if (!dialog.open || !state || el('body').inert) return;
    const turn = generation;
    const active = () => dialog.open && turn === generation && available() && openedAt === state;
    async function call(payload) {
      if (!active()) throw Error();
      const response = await request('sites', payload, state.token);
      if (!active()) throw Error();
      if (response.status === 401 || response.status === 403) {
        close();
        gate(true);
        throw Error();
      }
      const data = await response.json();
      if (!active()) throw Error();
      if (!response.ok) throw new InputProblem(data.error || '请核对当前清单。');
      return data;
    }
    el('body').inert = true;
    el('error').hidden = true;
    write('error', '');
    write('status', '正在检查本机清单…');
    let target;
    try {
      target = await task(call);
    } catch (error) {
      if (!active()) return;
      write('error', error instanceof InputProblem ? error.message : '本机检查未完成。请确认接入中心仍在运行，关闭后重试。');
      el('error').hidden = false;
      target = el('error');
    } finally {
      if (active()) {
        write('status', '');
        el('body').inert = false;
        if (target === el('site')) target.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  syncWizard();
  el('open').onclick = () => {
    if (!available() || busy || dialog.open) return;
    clear();
    openedAt = state;
    dialog.showModal();
    dialog.scrollTop = 0;
    run(async call => {
      ({ samples } = await call({ action: 'samples' }));
      for (const kind of ['static', 'node']) el(kind).disabled = !samples.some(item => item.kind === kind);
    });
  };

  async function read(file) {
    if (!file.size || file.size > 22 * 1024 || !/\.json$/i.test(file.name))
      throw new InputProblem('请选择不超过 22 KiB 的 JSON 清单文件。');
    try { return JSON.parse(await file.text()); }
    catch { throw new InputProblem('无法读取清单，请检查 JSON 文件格式。'); }
  }

  function display({ manifest: checked, rules, checks }, kind) {
    manifest = checked;
    const { site, routes } = checked;
    const isStatic = checked.kind === 'static';
    if (kind) el(kind).setAttribute('aria-pressed', 'true');
    el('intro').hidden = true;
    el('detail').hidden = false;
    write('site', site.id);
    const origin = document.createElement('small');
    origin.textContent = site.origin;
    el('site').append(origin);
    write('summary', (kind ? '虚构示例' : '本机导入') + ' · ' + (isStatic ? '静态站' : 'Node.js') +
      ' · ' + routes.length + ' 条路由，' + checks + ' 项清单检查');
    list('sites-rules', rules);
    for (const { method, path, access: permission } of routes) {
      const route = method + ' ' + path;
      el('route').add(new Option(route + ' · ' + access[permission], route));
    }
    const restricted = routes.findIndex(item => item.access === 'owner');
    el('route').selectedIndex = Math.max(0, restricted);
    write('manifest', JSON.stringify(checked, null, 2));
    write('next', isStatic
      ? '仅核对公开 GET 资源的清单声明，未读取实际文件。请在本地使用 Revive_Defense/onboarding/sites/static.mjs 从发布目录重新生成清单后对比。'
      : '这里只演练清单权限，不验证真实身份。开发者可在测试副本接入 Revive_Defense/onboarding/sites/node.mjs，由服务端确认角色并逐条复验。');
  }

  function check(kind, file) {
    run(async call => {
      resetSite();
      const source = file ? await read(file) : samples.find(item => item.kind === kind);
      display(await call({ action: 'check', manifest: source }), kind);
      return el('site');
    });
  }

  for (const kind of ['static', 'node']) el(kind).onclick = () => check(kind);
  el('file').onchange = () => {
    const file = el('file').files[0];
    el('file').value = '';
    if (file) check(null, file);
  };

  el('route').onchange = el('role').onchange = resetTrial;
  el('trial').onclick = () => run(async call => {
    resetTrial();
    const { method, path } = manifest.routes[el('route').selectedIndex];
    const role = el('role').value;
    const { allowed, reason } = await call({ action: 'trial', manifest, method, path, role });
    write('result', (allowed ? '允许' : '拒绝') + ' · ' + reason);
    el('result').classList.toggle('denied', !allowed);
    el('result').hidden = false;
    return el('result');
  });

  el('baseline').onchange = () => {
    const file = el('baseline').files[0];
    el('baseline').value = '';
    if (!file) return;
    run(async call => {
      write('changes', '');
      const baseline = await read(file);
      const { changes } = await call({ action: 'check', manifest, baseline });
      write('changes', changes.length ? '与旧清单相比，发现 ' + changes.length + ' 项变化' : '与旧清单一致，未发现变化。');
      for (const { label, before, after } of changes) {
        const row = document.createElement('div');
        const heading = document.createElement('strong');
        const was = document.createElement('p');
        const now = document.createElement('p');
        heading.textContent = label;
        was.textContent = '原来：' + before;
        now.textContent = '现在：' + after;
        row.append(heading, was, now);
        el('changes').append(row);
      }
      return el('changes');
    });
  };

  el('download').onclick = () => run(async call => {
    // Recheck the center session and export just the normalized declaration.
    const result = await call({ action: 'check', manifest });
    const blob = new Blob([JSON.stringify(result.manifest)], { type: 'application/json' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    try {
      link.href = url;
      link.download = 'revive-' + result.manifest.site.id + '.json';
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
})();
