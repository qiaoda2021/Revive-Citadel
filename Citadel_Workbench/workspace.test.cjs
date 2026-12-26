'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {openWorkspace} = require('./browser-helper.cjs');

const key = 'revive.workspace.simulation.v1';
const button = (name, value) => '[data-act="wb-' + name + '"]' + (value ? '[data-v="' + value + '"]' : '');
const click = (page, name, value) => page.locator(button(name, value)).click();
const menu = (page, id) => page.locator('.wb-side .wb-nav[data-v="' + id + '"]').click();
const issue = (page, id) => page.locator('tr[data-issue="' + id + '"] button');
const saved = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);

async function close(page) {
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({state:'hidden'});
}

async function download(page, format) {
  await click(page, 'report');
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, format)]);
  const ext = format === 'json' ? 'json' : 'txt';
  assert.match(file.suggestedFilename(), /^Revive-\d{4}-\d{2}-\d{2}\.(json|txt)$/);
  assert.ok(file.suggestedFilename().endsWith('.' + ext));
  const raw = await fs.readFile(await file.path(), 'utf8');
  return ext === 'json' ? JSON.parse(raw) : raw;
}

async function reset(page) {
  await click(page, 'reset');
  await Promise.all([page.waitForEvent('load'), click(page, 'do-reset')]);
  await page.locator('.wb-task').waitFor();
}

async function sampleFile(page, format, n) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(page,'sample-export',format)]);
  assert.equal(file.suggestedFilename(), 'Revive-demo-RV-1226-'+n+'.'+format);
  const content = await fs.readFile(await file.path(), 'utf8');
  return format === 'json' ? JSON.parse(content) : content;
}

test('模拟工单按编号、代号和状态查找，导出范围与列表一致，不影响原演示', async t => {
  const p = await openWorkspace(t);
  const initial = await saved(p);
  await menu(p,15);
  assert.equal(new URL(p.url()).hash,'#samples');
  const list=p.locator('.wb-samples tbody tr'), input=p.locator('#wb-sample-query');
  assert.equal(await list.count(),12);
  const all=await sampleFile(p,'json',12);
  assert.equal(all.synthetic,true);
  assert.equal(all.batch,'RV-1226');
  assert.equal(all.tickets.length,12);
  for(const k of ['ticketId','orderId'])assert.equal(new Set(all.tickets.map(row=>row[k])).size,12);
  await input.fill('  rv-1226-002 ');
  assert.equal(await list.count(),1);
  assert.match(await list.first().innerText(),/ORD-8347/);
  const csv=await sampleFile(p,'csv',1);
  assert.equal(csv.charCodeAt(0),0xfeff);
  assert.equal(csv.trim().split('\r\n').length,2);
  assert.ok(csv.includes('"RV-1226","RV-1226-002","ORD-8347","2026-12-26","DEMO-02","陶瓷杯","59.90","商品破损","处理中"'));
  await input.fill('DEMO-01');
  assert.equal(await list.count(),2);
  await p.selectOption('#wb-sample-status','closed');
  assert.deepEqual((await sampleFile(p,'json',1)).tickets,[all.tickets[7]]);
  await input.fill('ORD-8351');
  assert.equal(await list.count(),0);
  for (const fmt of ['csv','json'])assert.ok(await p.locator(button('sample-export',fmt)).isDisabled());
  await click(p,'sample-reset');
  assert.equal(await list.count(),12);
  await input.fill('跑鞋');
  assert.equal(await list.count(),2);
  await input.fill('"><i id="should-not-render">');
  await p.click('[data-act=lang]');
  assert.equal(await p.locator('#should-not-render').count(),0);
  await p.reload();
  assert.equal(await list.count(),12);
  await p.goto(p.url().split('#')[0]+'#tickets');
  assert.equal(await p.locator('.tickets .ticket').count(),6);
  assert.deepEqual(await saved(p),initial);
});

test('英文手机导航可打开模拟工单，切换语言保留编号筛选', async t => {
  const p=await openWorkspace(t,{width:320,height:700,lang:'en'});
  await click(p,'menu');
  await p.locator('dialog').getByRole('button',{name:'Sample tickets',exact:true}).click();
  await p.fill('#wb-sample-query','ord-8351');
  assert.match(await p.innerText('.wb-samples tbody'),/Light jacket/);
  assert.match(await sampleFile(p,'csv',1),/"Fit issue","Pending"/);
  for(const width of [320,390,760,801,1001,1231,1440]){
    await p.setViewportSize({width,height:700});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      document.querySelector('.wb-samples').scrollWidth<=document.querySelector('.wb-samples').clientWidth+1),String(width));
  }
  await p.click('[data-act=lang]');
  assert.match(await p.innerText('.wb-samples tbody'),/轻薄外套/);
  assert.equal(await p.locator('.wb-samples tbody tr').count(),1);
});

test('订单 v2 异常自动撤回，重新验证并批准，刷新后手动撤回只恢复 v1', async t => {
  const p = await openWorkspace(t);
  await click(p, 'proof', 'order');
  assert.match(await p.innerText('.wb-evidence ol'), /R102/);
  assert.equal(await p.locator('.wb-tests .ok').count(), 3);
  await click(p, 'approve');
  await p.check('#wb-fault');
  assert.equal(await saved(p), null);
  await close(p);
  await issue(p,'order').click();
  await click(p,'approve');
  await p.check('#wb-fault');
  await click(p, 'commit');
  assert.match(await p.innerText('dialog'), /已恢复发布前的状态/);
  await close(p);
  await p.locator('tr[data-issue="order"] button:focus').waitFor();
  const before = await download(p, 'json');
  const versions = data => data.memory.filter(m => m.id === 'order').map(m => m.version);
  assert.deepEqual(versions(before), [1]);
  assert.equal(before.history[0].status, 'rollback');
  assert.equal(before.simulation, true);

  await issue(p, 'order').click();
  await click(p, 'repair');
  assert.match(await p.innerText('dialog'), /待你确认/);
  await click(p, 'approve');
  assert.equal(await p.isChecked('#wb-fault'), false);
  await click(p, 'commit');
  assert.match(await p.innerText('dialog'), /发布后检查正常/);
  await p.reload();
  await menu(p, 13);
  await click(p, 'chain', 'order');
  assert.match(await p.innerText('dialog'), /v2 · 当前生效[\s\S]*v1/);
  await close(p);
  assert.deepEqual(versions(await download(p, 'json')), [2, 1]);
  await menu(p, 10);
  await issue(p, 'order').click();
  await click(p, 'undo');
  await click(p, 'commit');
  await close(p);
  await p.reload();
  const after = await download(p, 'json');
  assert.deepEqual(after.memory, before.memory);
  assert.equal(after.items[0].status, 'rollback');
  assert.deepEqual(after.history.slice(0, 4).map(h => h.action), ['undo','approve','repair','approve']);
  assert.match(await download(p, 'text'), /非真实检测[\s\S]*店主撤回发布[\s\S]*恢复到 v1[\s\S]*已自动回滚/);
  await click(p, 'patrol');
  assert.match(await p.innerText('dialog'), /6\/6/);
  await close(p);
  await menu(p, 14);
  assert.match(await p.locator('.wb-row').first().innerText(), /完成模拟巡检/);
  await reset(p);
  assert.equal(await saved(p), null);
  assert.equal((await download(p, 'json')).history.length, 12);
});

test('两种错误调价方案均不能批准，选择与改动说明一致，修正后仍需店主确认', async t => {
  const p = await openWorkspace(t);
  await issue(p, 'price').click();
  for (const [policy, failure] of [['reprice',2], ['frozen',1]]) {
    await p.selectOption('#wb-policy', policy);
    assert.equal(await p.locator('.wb-tests').isVisible(), false);
    const proposal = await p.innerText('.wb-changes div:last-child');
    await click(p, 'repair');
    assert.match(await p.innerText('dialog'), /验证没通过，已停止发布/);
    assert.equal(await p.locator(button('approve')).count(), 0);
    assert.equal(await p.locator('.wb-tests details').nth(failure).locator('.bad').count(), 1);
    assert.equal(await p.inputValue('#wb-policy'), policy);
    assert.equal(await p.innerText('.wb-changes div:last-child'), proposal);
  }
  await p.selectOption('#wb-policy', 'snapshot');
  await click(p, 'repair');
  await click(p, 'approve');
  await close(p);
  const report = await download(p, 'json');
  assert.equal(report.items[1].status, 'ready');
  assert.equal(report.memory.some(m => m.id === 'price'), false);
  assert.equal(report.history.filter(h => h.status === 'failed').length, 2);
});

test('筛选与搜索保留，复核后焦点跟随当前问题，浏览器前进后退同步标题', async t => {
  const p = await openWorkspace(t);
  await click(p, 'all');
  await click(p, 'filter', 'accepted');
  await p.fill('#wb-find', 'ntc-04');
  await issue(p, 'notice').click();
  await click(p, 'reopen');
  assert.equal(await p.locator(button('repair')).count(), 0);
  await close(p);
  await p.locator('tr[data-issue="notice"] button:focus').waitFor();
  assert.equal(await p.locator('.wb-filter.on').getAttribute('data-v'), 'open');
  await menu(p, 13);
  await p.goBack();
  await p.locator('.wb-heading h1:focus').waitFor();
  assert.equal(await p.inputValue('#wb-find'), 'ntc-04');
  assert.equal(await p.locator('#wb-rows [data-issue]').count(), 1);
  await p.goForward();
  await p.locator('.wb-memory').waitFor();
  assert.equal(await p.locator('.wb-nav[aria-current]').getAttribute('data-v'), '13');
  await click(p, 'retest', 'saved');
  assert.match(await p.innerText('dialog'), /FAV-03 · v2/);
  await close(p);
  await click(p, 'chain', 'saved');
  assert.match(await p.innerText('dialog'), /FAV-03 · v1/);
  await close(p);
  await menu(p,11);
  await click(p,'filter','all');
  await p.fill('#wb-find','PRC-02');
  await p.goBack();
  await p.locator('.wb-memory').waitFor();
  await p.goBack();
  assert.equal(await p.inputValue('#wb-find'), 'ntc-04');
  assert.equal(await p.locator('.wb-filter.on').getAttribute('data-v'), 'open');
  await p.goForward();
  await p.locator('.wb-memory').waitFor();
  await p.goForward();
  assert.equal(await p.inputValue('#wb-find'), 'PRC-02');
  assert.equal(await p.locator('.wb-filter.on').getAttribute('data-v'), 'all');
});

test('模拟流量图、键盘读数、时段、筛选和分页使用同一组样本', async t => {
  const p = await openWorkspace(t);
  await menu(p, 12);
  const metrics = () => p.locator('.ct-metrics strong').allTextContents();
  const chart = p.locator('.ct-plot');
  assert.deepEqual(await metrics(), ['12,486','128','1.03%']);
  await chart.press('Home');
  assert.match(await chart.getAttribute('aria-valuetext'), /643 次，拦截 5 次/);
  await chart.press('ArrowRight');
  assert.deepEqual(await p.locator('.ct-tooltip strong').allTextContents(), ['636','6']);
  await p.click('[data-ct-step="1"]');
  assert.match(await p.innerText('.ct-index'), /^2 \//);
  await p.click('[data-ct-range="6"]');
  assert.deepEqual(await metrics(), ['4,429','47','1.06%']);
  assert.equal(await chart.getAttribute('aria-valuemax'), '6');
  assert.equal(await p.innerText('.ct-index'), '1 / 2');
  await p.selectOption('.ct-select select','0');
  assert.equal(await p.innerText('.ct-total'), '3 组，共 21 次');
  assert.equal(await p.locator('[data-ct-step="1"]').getAttribute('aria-disabled'), 'true');
  await p.locator('.ct-record summary').first().click();
  assert.match(await p.locator('.ct-explanation').first().innerText(), /拦截说明/);
  await p.click('[data-ct-range="24"]');
  assert.equal(await p.inputValue('.ct-select select'), '0');
  assert.equal(await p.locator('.ct-series rect').count(), 24);
  await click(p,'replay');
  await p.locator('main h1:focus').waitFor();
  assert.match(await p.innerText('main h1'), /自动化防护/);
});

async function checkWidth(p) {
  const overflow = await p.evaluate(() => {
    const nodes = [document.documentElement, ...document.querySelectorAll(
      '.wb-bar,.wb-quick,.wb-actions,.wb-stat,.wb-cta,.wb-task,.wb-foot,.wb-progress,.wb-rule,.wb-row,dialog[open],dialog .wb-between,dialog .wb-bottom'
    )];
    return nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map(n => n.className || n.tagName);
  });
  assert.deepEqual(overflow, [], p.url() + ' @ ' + p.viewportSize().width);
}

for (const lang of ['zh','en']) {
  test(lang + ' 窄屏总览可导出，详情、审批、导航和长文本无横向溢出', async t => {
    const p = await openWorkspace(t, {width:320,height:720,lang});
    for (const width of [320,375,390,560,768,1024]) {
      await p.setViewportSize({width,height:740});
      await checkWidth(p);
      assert.equal(await p.locator(button('report')).isVisible(), true);
      assert.match(await p.innerText('.wb-heading'), /模拟|演示|demo|simulated/i);
    }
    await p.setViewportSize({width:320,height:640});
    const text = await download(p, 'text');
    if (lang === 'en') assert.doesNotMatch(text, /\p{Script=Han}/u);
    await click(p, 'proof', 'order');
    await checkWidth(p);
    await click(p, 'approve');
    await checkWidth(p);
    await click(p, 'commit');
    await checkWidth(p);
    await close(p);
    for (const tab of [11,12,13,14]) {
      await click(p, 'menu');
      await p.locator('dialog .wb-nav[data-v="' + tab + '"]').click();
      await checkWidth(p);
      if (lang === 'en') assert.doesNotMatch(await p.innerText('main'), /\p{Script=Han}/u);
    }
  });
}

test('最后一条记录能刷新恢复，超限暂停写入，报告包含全部变更', async t => {
  const p = await openWorkspace(t);
  await p.evaluate(k => localStorage.setItem(k,JSON.stringify({
    v:1, actions:Array(2047).fill(['patrol','site'])
  })), key);
  await p.reload();
  await click(p, 'patrol');
  assert.match(await p.innerText('dialog .wb-storage'), /2,048/);
  await close(p);
  await p.reload();
  assert.equal(await p.locator(button('patrol')).isDisabled(), true);
  await issue(p,'order').click();
  assert.equal(await p.locator(button('approve')).isDisabled(), true);
  await close(p);
  const report = await download(p, 'json');
  assert.equal(report.history.length, 2048 + 12);
  assert.equal((await saved(p)).actions.length, 2048);
  await reset(p);
  assert.equal(await p.locator(button('patrol')).isEnabled(), true);
});

test('损坏的记录保持原样，取消重置不清除数据，确认只移除工作台本身的键', async t => {
  const p = await openWorkspace(t);
  await p.evaluate(k => {
    localStorage.setItem(k,'{invalid');
    localStorage.setItem('citadel_demo_rules_v1','untouched');
  }, key);
  await p.reload();
  assert.match(await p.innerText('.wb-storage'), /无法恢复/);
  assert.equal(await p.locator(button('patrol')).isDisabled(), true);
  assert.equal(await p.locator(button('report')).isDisabled(), true);
  await click(p, 'reset');
  await close(p);
  assert.equal(await p.evaluate(k => localStorage.getItem(k), key), '{invalid');
  await reset(p);
  assert.equal(await saved(p), null);
  assert.equal(await p.evaluate(() => localStorage.getItem('citadel_demo_rules_v1')), 'untouched');
  assert.equal(await p.locator('.wb-storage').count(), 0);
});

test('保存失败时明确提示，仍可导出本页操作，重置失败时不谎报成功', async t => {
  const p = await openWorkspace(t,{lang:'en'});
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {throw new DOMException('Full','QuotaExceededError')};
    Storage.prototype.removeItem = () => {throw new DOMException('Denied','SecurityError')};
  });
  await click(p,'patrol');
  assert.match(await p.innerText('dialog .wb-storage'), /cannot save/);
  await close(p);
  assert.equal((await download(p,'json')).history[0].action, 'patrol');
  await click(p,'reset');
  await click(p,'do-reset');
  assert.match(await p.innerText('dialog'), /Reset failed/);
  await close(p);
  assert.equal((await download(p,'json')).history.length, 13);
});

test('首次读取失败不能覆盖或删除已有记录', async t => {
  const p = await openWorkspace(t);
  const old = {v:1,actions:[['approve','order','healthy']]};
  await p.evaluate(([k,data]) => localStorage.setItem(k, JSON.stringify(data)), [key,old]);
  await p.addInitScript(k => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function(name) {
      if (name !== k) return read.call(this,name);
      Storage.prototype.getItem = read;
      throw new DOMException('Unavailable','SecurityError');
    };
  }, key);
  await p.reload();
  assert.match(await p.innerText('main .wb-storage'), /无法读取/);
  await click(p,'patrol');
  await close(p);
  assert.deepEqual(await saved(p), old);
  await click(p,'reset');
  await click(p,'do-reset');
  assert.match(await p.innerText('dialog'), /重置未完成/);
  assert.deepEqual(await saved(p), old);
});

test('另一标签页先保存时保留新记录，过期页面可导出但不能覆盖或重置', async t => {
  const p = await openWorkspace(t);
  const second = await p.context().newPage();
  await second.goto(p.url());
  await issue(second,'order').click();
  await click(second,'approve');
  await click(second,'commit');
  const latest = await saved(second);
  assert.deepEqual(latest.actions, [['approve','order','healthy']]);
  await click(p,'patrol');
  assert.match(await p.innerText('dialog .wb-storage'), /其他页面已更改/);
  await close(p);
  assert.equal((await download(p,'json')).history[0].action, 'patrol');
  assert.deepEqual(await saved(p), latest);
  await click(p,'reset');
  await click(p,'do-reset');
  assert.match(await p.innerText('dialog'), /重置未完成/);
  assert.deepEqual(await saved(p), latest);
  await p.reload();
  assert.match(await p.innerText('tr[data-issue="order"]'), /已修复/);
});
