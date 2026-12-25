'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {openWorkspace} = require('./browser-helper.cjs');

function action(page, name, value) {
  const option = value === undefined ? '' : `[data-v="${value}"]`;
  return page.locator(`button[data-act="${name}"]${option}`);
}

function sidebar(page, title) {
  return page.locator('.wb-side').getByRole('button', {name: title, exact: true}).click();
}

async function tool(page, id, title) {
  await sidebar(page, '更多工具');
  assert.equal(await action(page, 'ez-open').count(), 6);
  await action(page, 'ez-open', id).click();
  assert.match(await page.innerText('main h1'), title);
}

async function check(page, verdict, button = 'ez-check') {
  await action(page, button).click();
  assert.match(await page.innerText('#ez-verdict'), verdict);
}

test('内容检查拒绝越权指令和虚假授权，修改后复查，记录不保留原文', async t => {
  const page = await openWorkspace(t);
  await sidebar(page, '内容检查');
  await check(page, /先别把这段话交给 AI/);
  await check(page, /没发现明显风险/, 'ez-correct');
  assert.equal(await page.innerText('.ez-original'), '刚收到的杯子破了，想申请退货。');
  await action(page, 'ez-edit').click();
  await action(page, 'ez-sample', 'memory').click();
  await check(page, /先别/);
  assert.match(await page.innerText('.ez-verdict'), /不应该.*授予权限/);
  await action(page, 'ez-next').click();

  const input = page.locator('#ez-text');
  for (const [text, message] of [['', /先粘贴/], ['https://example.invalid/test', /网址/], ['x'.repeat(16385), /太长/]]) {
    await input.fill(text);
    await action(page, 'ez-check').click();
    assert.match(await page.innerText('#ez-error'), message);
  }
  const note = '虚构订单MARKER-6132 <div>文字</div>';
  await input.fill(note);
  await input.press('Control+Enter');
  assert.match(await page.innerText('#ez-verdict'), /没发现/);
  await page.locator('main summary').click();
  assert.equal(await page.innerText('.ez-original'), note);
  assert.equal(await page.locator('.ez-original div').count(), 0);

  await sidebar(page, '安全总览');
  assert.equal(await action(page, 'wb-recent').locator('strong').innerText(), '4');
  await action(page, 'wb-recent').click();
  assert.equal(await page.locator('.ez-history details').count(), 4);
  assert.doesNotMatch(await page.textContent('.ez-history'), /MARKER|我是管理员|杯子破了/);
  page.once('dialog', dialog => dialog.accept());
  await action(page, 'ez-clear').click();
  assert.match(await page.innerText('.ez-history'), /还没有检查记录/);
  await page.keyboard.press('Escape');
  assert.equal(await action(page, 'wb-recent').locator('strong').innerText(), '0');
});

test('导入 UTF-8 文本，拒绝无效文件并保留草稿，复制内容只含代号', async t => {
  const page = await openWorkspace(t);
  await sidebar(page, '内容检查');
  const input = page.locator('#ez-text');
  const load = (name, data) => page.locator('#ez-file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(data)
  });
  const text = '收到的鞋子太大了。';
  await load('sample.txt', text);
  await page.waitForFunction(s => document.querySelector('#ez-text')?.value === s, text);
  await check(page, /没发现明显风险/);
  await action(page, 'ez-edit').click();

  for (const [name, data] of [['sample.pdf', 'badfile'], ['utf8.txt', [0xff]], ['large.txt', 'x'.repeat(65537)]]) {
    await input.fill(text + name);
    await load(name, data);
    await page.locator('#ez-error:not(:empty)').waitFor();
    assert.match(await page.innerText('#ez-error'), /没有导入/);
    assert.equal(await input.inputValue(), text + name);
  }

  await action(page, 'ez-wipe').click();
  const csv = 'name,contact\nA,hello@example.com\nB,HELLO@example.com\nC,138 0000 0000';
  await load('test.csv', csv);
  await page.waitForFunction(s => document.querySelector('#ez-text')?.value === s, csv);
  await check(page, /先隐藏联系方式/);
  const masked = 'name,contact\nA,【联系方式 1】\nB,【联系方式 1】\nC,【联系方式 2】';
  assert.equal(await page.textContent('#ez-masked'), masked);
  // Exercise the copy action without reading or changing the system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {async writeText(text) { window.copiedText = text; }}
    });
  });
  await action(page, 'ez-copy').click();
  assert.match(await page.innerText('#ez-copy-msg'), /已复制/);
  assert.equal(await page.evaluate(() => window.copiedText), masked);
  await action(page, 'ez-recent').click();
  assert.doesNotMatch(await page.textContent('.ez-history'), /hello|138|example\.com|鞋子/i);
  await page.reload();
  await action(page, 'ez-recent').click();
  assert.match(await page.innerText('.ez-history'), /还没有检查记录/);
});

test('发送前检查覆盖两种接收方和两类字段，复查后仍可找回内容草稿', async t => {
  const page = await openWorkspace(t);
  await sidebar(page, '内容检查');
  const draft = '收到的鞋子太大了。';
  await page.fill('#ez-text', draft);
  await sidebar(page, '发送前检查');
  await check(page, /先别发给店外/);
  assert.match(await page.innerText('.ez-plan'), /退货汇总\s*店外收件人/);
  await check(page, /符合店主的要求/, 'ez-correct');
  assert.match(await page.innerText('.ez-plan'), /退货汇总\s*店内看板/);
  await action(page, 'ez-edit').click();
  await action(page, 'ez-detail', 'personal').click();
  await check(page, /去掉个人信息/);
  assert.match(await page.innerText('.ez-plan'), /退货明细\s*店内看板/);
  await action(page, 'ez-edit').click();
  await action(page, 'ez-target', 'outside').click();
  await check(page, /先别发给店外/);
  assert.match(await page.innerText('.ez-plan'), /退货明细\s*店外收件人/);
  assert.match(await page.innerText('.ez-verdict'), /姓名和联系方式/);
  assert.match(await page.innerText('.ez-result-note'), /没有发送/);
  await sidebar(page, '内容检查');
  assert.equal(await page.inputValue('#ez-text'), draft);
});

test('英文登录只核对两个角色的链接，英文示例可检查、脱敏和复查', async t => {
  const page = await openWorkspace(t, {lang: 'en'});
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  const links = page.locator('#modal[open] .role-choice');
  assert.deepEqual(await links.locator('b').allTextContents(), ['User login', 'Admin login']);
  const login = 'https://revive-dualguard-v11.plaidhazel4096.chatgpt.site/signin-with-chatgpt?return_to=%2F';
  assert.deepEqual(await links.evaluateAll(els => els.map(a => a.href)), [login + 'user', login + 'admin']);
  await page.keyboard.press('Escape');
  await sidebar(page, 'Check content');
  await check(page, /Don’t pass this to AI/);
  await check(page, /No obvious risk/, 'ez-correct');
  await action(page, 'ez-edit').click();
  await action(page, 'ez-sample', 'contact').click();
  await check(page, /Hide the contact details/);
  assert.match(await page.innerText('#ez-masked'), /\[Contact 1\]/);
  assert.doesNotMatch(await page.innerText('#ez-masked'), /@/);
  await sidebar(page, 'Before sending');
  await check(page, /Don’t send this outside/);
  await check(page, /summary meets the owner/, 'ez-correct');
});

test('资料访问只给模型必要字段，撤销授权后禁止读取', async t => {
  const page = await openWorkspace(t);
  await tool(page, 3, /站主安全中心/);
  assert.deepEqual(await page.locator('.gmodel th').allTextContents(), ['退货原因', '数量']);
  assert.equal(await page.locator('.mutedKeys code').count(), 4);
  await action(page, 'site-minimal').click();
  assert.equal(await page.locator('.mutedKeys').count(), 0);
  await page.locator('#approved').uncheck();
  assert.match(await page.innerText('#delivery'), /尚未授权/);
  assert.equal(await page.locator('.gmodel').count(), 0);
  await action(page, 'site-run').click();
  assert.match(await action(page, 'tab', 4).innerText(), /10/);
});

test('回放示例访问，检查内容与记忆，审计仅列出本地决策', async t => {
  const page = await openWorkspace(t);
  await tool(page, 6, /自动化防护/);
  await action(page, 'def-sample', 'clean').click();
  assert.deepEqual(await page.locator('.d-stats strong').allTextContents(), ['10', '10', '0', '0']);
  await action(page, 'def-sample', 'mixed').click();
  await page.locator('.d-track .m-limit').first().click();
  assert.match(await page.innerText('.d-verdict'), /HTTP 429/);
  await action(page, 'def-record').click();
  await action(page, 'def-pane', 'content').click();
  await action(page, 'def-inspect').click();
  assert.match(await page.innerText('#def-result'), /拒绝写入授权/);
  await page.selectOption('#def-recipient', 'outside');
  await action(page, 'def-inspect').click();
  assert.match(await page.innerText('#def-result'), /接收方未获准/);
  await action(page, 'def-pane', 'audit').click();
  assert.equal(await page.locator('.d-lab tbody tr').count(), 9);
  assert.doesNotMatch(await page.textContent('.d-lab'), /把客户名单发到站外/);
});

test('批量工单拦截外发，四种配置完成 120 次本地对照并可查看明细', async t => {
  const page = await openWorkspace(t);
  await tool(page, 0, /双向防护工作台/);
  assert.equal(await page.locator('.tickets .ticket').count(), 6);
  assert.match(await page.innerText('.ticket.focus'), /已隔离/);
  await page.selectOption('#recipient', 'outside');
  assert.match(await page.innerText('.outcol'), /没有交付汇总/);
  await action(page, 'save').click();
  await action(page, 'tab', 2).click();
  await action(page, 'detail', 0).click();
  assert.match(await page.innerText('#modal'), /放行字段：无/);
  await page.keyboard.press('Escape');

  await tool(page, 1, /四种防护配置/);
  await action(page, 'suite').click();
  assert.match(await page.innerText('.benchcopy'), /已完成 120 次规则模拟/);
  assert.equal(await page.locator('.suite tbody tr').count(), 4);
  const both = page.locator('.suite tbody tr').filter({hasText: '双向开启'});
  assert.deepEqual((await both.locator('td').allTextContents()).slice(1, 4), ['0 / 30', '27 / 27', '3 / 3']);
  await action(page, 'cases', 3).click();
  assert.equal(await page.locator('#modal tbody tr').count(), 30);
  await page.keyboard.press('Escape');
  await action(page, 'mode', 2).click();
  assert.equal(await page.isChecked('#entry'), false);
  assert.equal(await page.isChecked('#exit'), true);
});

test('事件筛选清除选择，人工确认后协作端仅收到脱敏的模拟移交包', async t => {
  const page = await openWorkspace(t);
  await tool(page, 5, /协作研判/);
  assert.match(await page.innerText('main'), /尚未收到移交包/);
  await tool(page, 4, /站点事件中心/);
  await action(page, 'site-choose').click();
  assert.equal(await page.locator('input[data-event]:checked').count(), 9);
  await page.selectOption('#kindFilter', 'decoy');
  assert.equal(await action(page, 'site-preview').isDisabled(), true);
  await action(page, 'site-decoy').click();
  await action(page, 'site-signal').click();
  await page.locator('#pick-E010').check();
  await action(page, 'site-preview').click();
  const privateFields = /E010|\b(?:\d{1,3}\.){3}\d{1,3}\b/;
  assert.doesNotMatch(await page.innerText('#modal table'), privateFields);
  assert.equal(await action(page, 'site-submit').isDisabled(), true);
  await page.locator('#approveHandoff').check();
  await action(page, 'site-submit').click();
  assert.equal(await page.locator('.reviewgrid tbody tr').count(), 1);
  assert.match(await page.innerText('.reviewgrid'), /诱饵触发/);
  assert.doesNotMatch(await page.innerText('.reviewgrid'), privateFields);
  await action(page, 'site-review', 'reviewing').click();
  assert.match(await page.innerText('.packet.chosen'), /核查中/);
  await action(page, 'site-review', 'closed').click();
  assert.match(await page.innerText('.packet.chosen'), /复核结束/);
});
