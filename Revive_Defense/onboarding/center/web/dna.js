'use strict';

// Separate from the six-step installation flow. Only an explicit confirmation
// sends a ticket. No draft, confirmation or file is put in browser storage.
const dnaWorkspace = (() => {
  const el = key => document.getElementById('dna-' + key);
  const show = (key, value) => { el(key).hidden = !value; };
  const write = (key, value) => { el(key).textContent = value; };
  const node = (tag, value = '', style = '') => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (style) item.className = style;
    return item;
  };
  const format = value => JSON.stringify(value, null, 2);
  let sites = [], samples = [], record, candidate, deadline, snapshot;
  let pending = false, focusDetail = false, generation = 0, opener, scroll;
  class UserError extends Error {}

  function invalidate(message = '') {
    clearTimeout(deadline);
    el('impact')?.remove();
    snapshot = null;
    if (candidate) candidate.ticket = null;
    el('ack').checked = false;
    el('ack').disabled = true;
    el('confirm').disabled = true;
    write('hint', message);
  }

  function resetDetail() {
    invalidate();
    record = candidate = null;
    el('edit').onclick = el('restore').onclick = el('retest').onclick = null;
    write('confirm', '确认保存');
    for (const id of ['site', 'meta', 'config', 'version', 'history', 'rules', 'report', 'changes']) write(id, '');
    el('structure').open = false;
    show('detail', false);
    show('start', true);
  }

  function clear() {
    generation++;
    pending = focusDetail = false;
    sites = samples = [];
    resetDetail();
    for (const id of ['workspace', 'open', 'shortcut', 'back', 'error']) show(id, false);
    for (const id of ['example', 'error', 'status', 'sites']) write(id, '');
    el('template').open = false;
    el('file').value = '';
    el('body').inert = false;
    el('back').disabled = false;
    el('sample-0').disabled = el('sample-1').disabled = true;
    el('sample-0').onclick = el('sample-1').onclick = null;
  }

  async function run(job) {
    if (pending || !state || el('workspace').hidden) return;
    const turn = generation;
    const call = async payload => {
      if (turn !== generation) throw Error();
      const reply = await request('dna', payload, state.token);
      if (turn !== generation) throw Error();
      if (reply.status === 401 || reply.status === 403) {
        gate(true);
        throw Error();
      }
      const data = await reply.json();
      if (turn !== generation) throw Error();
      if (!reply.ok) throw new UserError(data.error || '操作未完成，请刷新列表后核对版本。');
      return data;
    };
    pending = el('body').inert = el('back').disabled = true;
    show('error', false);
    write('status', '正在核对本机档案…');
    try {
      const result = await job(call);
      if (turn === generation) write('status', result || '');
    } catch (error) {
      if (turn !== generation) return;
      write('status', '');
      write('error', error instanceof UserError ? error.message : '未能核对操作结果。请刷新列表查看已保存的版本，勿重复确认。');
      show('error', true);
      el('error').scrollIntoView({ block: 'nearest' });
    } finally {
      if (turn === generation) {
        pending = el('body').inert = el('back').disabled = false;
        if (focusDetail) {
          focusDetail = false;
          el('site').focus({ preventScroll: true });
          const top = el('detail').getBoundingClientRect().top;
          if (top < 0 || top > window.innerHeight / 2) el('detail').scrollIntoView({ block: 'start' });
        }
      }
    }
  }

  function listSites(selected) {
    const buttons = sites.map(({ site, version }) => {
      const button = node('button');
      button.dataset.site = site.id;
      if (selected?.id === site.id && selected.origin === site.origin) button.setAttribute('aria-current', 'true');
      const label = node('span', site.id + ' · v' + version);
      label.append(node('small', site.origin));
      button.append(label);
      button.onclick = () => read(site);
      return button;
    });
    el('sites').replaceChildren(...(buttons.length ? buttons : [node('p', '暂无已保存的档案。', 'hint')]));
  }

  function refresh() {
    run(async call => {
      // A list response is not a rebase: keep the inputs and their original base.
      if (candidate) invalidate('已保留草稿。请重新验证后再确认。');
      const selected = (candidate || record)?.source.site;
      const previous = sites.find(entry => entry.site.id === selected?.id);
      ({ sites, samples } = await call({ action: 'list' }));
      listSites(selected);
      const head = sites.find(entry => entry.site.id === selected?.id);
      if (candidate && ((head?.version || 0) !== candidate.base || (head && head.site.origin !== selected.origin)))
        invalidate('站点版本已变化。请先复制未保存的修改，再重新读取档案并核对差异。');
      if (record && head?.version > previous?.version) {
        write('version', '历史版本 v' + record.version);
        show('edit', false);
        show('restore', false);
        show('history', false);
        write('meta', '此站点已有更新。请重新读取档案后再编辑或恢复。');
      }
      write('example', format(samples[0]));
      for (const [index, sample] of samples.entries()) {
        const button = el('sample-' + index);
        button.disabled = false;
        button.onclick = () => load(sample);
      }
    });
  }

  function open(event) {
    if (!state || busy || !el('workspace').hidden) return;
    opener = event.currentTarget;
    scroll = window.scrollY;
    visible('wizard', false);
    visible('reset', false);
    show('open', false);
    show('back', true);
    show('workspace', true);
    el('title').focus();
    window.scrollTo(0, 0);
    refresh();
  }
  el('open').onclick = el('shortcut').onclick = open;
  el('back').onclick = () => {
    if (pending || !state) return;
    clear();
    visible('wizard', true);
    visible('reset', true);
    show('open', true);
    show('shortcut', true);
    opener.focus({ preventScroll: true });
    window.scrollTo(0, scroll);
  };
  el('refresh').onclick = refresh;

  function diff(changes, base) {
    const title = base ? '与 v' + base + ' 的差异' : '首次建档';
    el('changes').replaceChildren(node('h2', title + ' · ' + changes.length + ' 项'));
    el('changes').classList.toggle('initial', !base);
    for (const { label, before, after } of changes) {
      const row = node('div');
      row.append(node('strong', label));
      if (base) row.append(node('p', '原来：' + (before || '无')), node('p', '现在：' + (after || '无')));
      else row.append(node('span', after));
      el('changes').append(row);
    }
  }

  function priceExamples({ before, after, original, rows }, base) {
    const money = cents => '¥' + (cents / 100).toFixed(2);
    const verdict = pass => pass === null ? '未检查' : pass ? '通过' : '拒绝';
    const label = before === null ? '开启降价保护' : after === null ? '停止检查降价' :
      '降价上限' + (before < after ? '放宽' : '收紧');
    const limit = n => n === null ? '未检查' : n + '%';
    const table = node('table');
    const caption = node('caption');
    caption.append(node('strong', label + ' · ' + limit(before) + ' → ' + limit(after)),
      node('span', '虚构商品原价 ' + money(original) + '，对照最低允许价和再降一分的结果。'));
    table.append(caption);
    const header = table.createTHead().insertRow();
    for (const title of ['试调价', base ? '当前 v' + base : '建档前', '候选 v' + (base + 1)]) {
      const cell = node('th', title);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const line = body.insertRow();
      const price = node('th', money(row.cents));
      price.scope = 'row';
      line.append(price, node('td', verdict(row.before)), node('td', verdict(row.after)));
      if (row.before !== row.after) line.className = 'changed';
    }
    return table;
  }

  function showImpact({ before, after, transitions, price }, base) {
    const panel = node('section');
    panel.id = 'dna-impact';
    panel.setAttribute('aria-labelledby', 'dna-impact-title');
    const heading = node('div', '', 'heading');
    const title = node('h2', '本机演练影响');
    title.id = 'dna-impact-title';
    const count = base && before !== after ? before + ' → ' + after : after;
    heading.append(title, node('span', '选用 ' + count + ' 条规则'));
    panel.append(heading);
    const effects = new Map();
    for (const change of transitions) {
      const action = change.before === null ? (change.after ? '新增' : '新增但未开启') :
        change.after === null ? (change.before ? '移除' : '移除未开启项') : change.after ? '开启' : '关闭';
      if (!effects.has(action)) effects.set(action, []);
      effects.get(action).push(change.title);
    }
    for (const [action, names] of effects) {
      const row = node('p');
      row.append(node('strong', action), names.join('、'));
      panel.append(row);
    }
    if (price) panel.append(priceExamples(price, base));
    if (!effects.size && !price) panel.append(node('p', '选用的规则和降价判断保持不变。'));
    panel.append(node('small', '仅对照本机档案，保存后不会改变线上店铺。'));
    el('report').after(panel);
  }

  function rulesFor(data, editable, retest) {
    const { report, rules } = data;
    const title = retest ? '复验' : candidate ? '隔离验证' : '保存时验证';
    write('report', title + (report.ok ? '通过' : '未通过') + ' · ' + report.results.length + ' 条规则，' + report.checks + ' 项检查');
    el('report').className = report.ok ? '' : 'fail';
    el('rules').replaceChildren();
    for (const rule of rules) {
      const { id, title, detail, required, enabled, note } = rule;
      const row = node('div');
      row.dataset.rule = id;
      const heading = node('div', '', 'heading');
      heading.append(node('strong', title));
      const check = node('input');
      check.type = 'checkbox';
      check.checked = enabled;
      check.disabled = required || !editable;
      check.id = 'dna-enabled-' + id;
      check.setAttribute('aria-label', '选用' + title);
      const label = node('label', '', 'dna-check');
      label.append(check, required ? '必需' : editable ? '选用' : enabled ? '已选用' : '未选用');
      heading.append(label);
      row.append(heading, node('p', id === 'priceGuard' && editable ? '检查单次降价是否超过设定上限。' : detail));
      const result = report.results.find(item => item.id === id);
      if (result) row.append(node('p', (result.passed ? '通过 · ' : '未通过 · ') + result.detail,
        result.passed ? 'dna-result' : 'dna-result dna-failed'));
      if (editable) {
        if (id === 'priceGuard') {
          const limit = node('label', '单次降价上限', 'dna-threshold');
          const threshold = node('input');
          threshold.type = 'number';
          threshold.id = 'dna-threshold';
          threshold.min = '1';
          threshold.max = '99';
          threshold.value = data.source.settings.maxPriceDrop;
          limit.append(threshold, '%');
          row.append(limit);
        }
        const field = node('input');
        field.type = 'text';
        field.id = 'dna-note-' + id;
        field.setAttribute('aria-label', title + '备注');
        field.maxLength = 120;
        field.autocomplete = 'off';
        field.placeholder = '备注（选填，不含个人信息）';
        field.value = note;
        row.append(field);
      } else if (note) row.append(node('p', '备注：' + note));
      el('rules').append(row);
    }
  }

  function detail(data, version) {
    const { site } = data.source;
    listSites(site);
    show('start', false);
    show('detail', true);
    show('review', !!candidate);
    show('view', !!record);
    show('history', !!record);
    write('site', site.id + ' · ' + site.origin);
    write('version', version);
    write('meta', (record ? date(data.at) + ' 保存' : '草稿未保存，切换站点或返回向导会丢弃本次修改') +
      (data.restoredFrom ? ' · 从 v' + data.restoredFrom + ' 恢复，保留全部历史' : ''));
    write('config', format(data.source));
    rulesFor(data, candidate && !candidate.restoredFrom, false);
    diff(data.changes, candidate ? data.base : data.version - 1);
    // run() focuses the new result after removing inert.
    focusDetail = true;
  }

  function saved({ head, history, record: value }) {
    resetDetail();
    record = value;
    const { site } = record.source;
    // A read can discover a newer head saved in another tab, even while
    // displaying a historical record. Imports must use that same head.
    const latest = history.find(entry => entry.version === head);
    sites = sites.filter(entry => entry.site.id !== site.id);
    sites.push({ site, version: head, at: latest.at });
    sites.sort((a, b) => b.at - a.at || a.site.id.localeCompare(b.site.id));
    const current = record.version === head;
    show('edit', current);
    show('restore', !current);
    el('history').replaceChildren(...history.map(({ version, at, restoredFrom }) => {
      const item = node('button', 'v' + version + (version === head ? ' · 当前' : ''));
      item.title = date(at) + (restoredFrom ? ' · 恢复自 v' + restoredFrom : '');
      item.dataset.version = version;
      if (version === record.version) item.setAttribute('aria-current', 'true');
      item.onclick = () => read(site, version);
      return item;
    }));
    el('restore').onclick = () => preview({ action: 'previewRestore', site, version: record.version, base: head });
    el('edit').onclick = () => preview({ action: 'preview', source: record.source, base: head });
    el('retest').onclick = () => run(async call => {
      const { report } = await call({ action: 'retest', site, version: record.version });
      rulesFor({ ...record, report }, false, true);
      el('report').scrollIntoView({ block: 'nearest' });
    });
    detail(record, (current ? '当前' : '历史') + '版本 v' + record.version);
  }

  function read(site, version) {
    run(async call => {
      resetDetail();
      saved(await call({ action: 'read', site, version }));
    });
  }

  function draft() {
    const { source, base, rules, restoredFrom } = candidate;
    if (restoredFrom) return { action: 'previewRestore', site: source.site, version: restoredFrom, base };
    const input = structuredClone(source);
    if (el('threshold')) input.settings.maxPriceDrop = el('threshold').valueAsNumber;
    const edits = rules.map(({ id }) => ({
      id, enabled: el('enabled-' + id).checked, note: el('note-' + id).value
    }));
    return { action: 'preview', source: input, base, edits };
  }

  function reviewed(result) {
    resetDetail();
    candidate = result;
    detail(candidate, '候选版本 v' + (candidate.base + 1));
    write('confirm', '确认保存为 v' + (candidate.base + 1));
    if (!candidate.report.ok) return invalidate('未通过隔离验证，请检查规则和原始配置后再试。');
    if (!candidate.ticket) return invalidate(candidate.restoredFrom
      ? '该历史版本与当前版本一致，无需恢复。请在“我的站点”中选择该站点，返回当前版本。'
      : '与当前版本一致。修改规则并重新验证后，才会生成新版本。');
    if (candidate.impact) showImpact(candidate.impact, candidate.base);
    snapshot = format(draft());
    el('ack').disabled = false;
    write('hint', '请在 ' + date(candidate.expiresAt) + ' 前确认。修改规则或预览过期后需要重新验证。');
    deadline = setTimeout(() => invalidate('预览已过期，请重新验证。'), Math.max(0, candidate.expiresAt - Date.now()));
  }

  function preview(payload) {
    run(async call => {
      invalidate('请重新验证后再确认。');
      reviewed(await call(payload));
    });
  }

  function load(sample, file) {
    run(async call => {
      if (candidate) invalidate('已保留草稿。请重新验证后再确认。');
      let source = sample;
      if (file) {
        if (!file.size || file.size > 32768 || !/\.json$/i.test(file.name))
          throw new UserError('请选择大小不超过 32 KB 的 JSON 配置文件。');
        try { source = JSON.parse(await file.text()); }
        catch { throw new UserError('无法读取配置，请检查 JSON 格式。'); }
      }
      const base = sites.find(entry => entry.site.id === source?.site?.id)?.version || 0;
      const result = await call({ action: 'preview', source, base });
      if (file && candidate && !result.report.ok)
        throw new UserError('导入的配置未通过隔离验证，已保留原草稿。');
      reviewed(result);
    });
  }

  el('file').onchange = () => {
    const file = el('file').files[0];
    el('file').value = '';
    if (file) load(null, file);
  };
  el('rules').oninput = () => {
    if (!candidate) return;
    invalidate('规则已更改，请重新验证并核对差异。');
    el('report').className = 'dirty';
    write('report', '待重新验证');
    write('changes', '');
    for (const result of el('rules').querySelectorAll('.dna-result, .dna-failed')) result.remove();
  };
  el('preview').onclick = () => {
    if (candidate) preview(draft());
  };
  el('ack').onchange = () => {
    el('confirm').disabled = !el('ack').checked || !candidate?.ticket;
  };
  el('confirm').onclick = () => run(async call => {
    if (!candidate?.ticket || !el('ack').checked || Date.now() >= candidate.expiresAt || snapshot !== format(draft()))
      return invalidate('预览过期或内容发生变化，请重新验证。');
    const { ticket, source: { site }, base } = candidate;
    invalidate('如未能确认保存，请刷新列表核对最新版本。');
    const result = await call({ action: 'confirm', site, base, ticket });
    saved(result);
    return site.id + ' · 已保存为本机档案 v' + result.head + '。';
  });

  return { clear };
})();
