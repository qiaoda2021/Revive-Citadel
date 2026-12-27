'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openLab } = require('./preview.cjs');
const { openAnalysisConsole } = require('./analysis-preview.cjs');

const shots = process.env.REVIVE_CONSOLE_SHOTS === '1'
  ? mkdtempSync(join(tmpdir(), 'revive-local-analysis-')) : null;
if (shots) console.log('临时演示截图目录', shots);

for (const mobile of [false, true]) {
  test('Edge ' + (mobile ? '手机' : '桌面') + ' · 一次真实筛选拦截、本地建议、失效清屏和请求范围', async t => {
    const instance = await openLab({ mobile });
    t.after(instance.close);
    const { context, lab } = instance;
    const base = lab.agent.url;
    const unexpected = [], errors = [], rejected = [];
    context.on('weberror', error => errors.push(error.error().name));
    context.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== base || request.method() !== 'GET' ||
          /\/(defense-review|check|ai-settings)$/.test(url.pathname)) unexpected.push(request.method());
    });
    context.on('response', response => {
      if (response.url() === base + '/api/revive/state?hours=12') rejected.push(response.status());
    });
    const page = await openAnalysisConsole(instance);
    assert.equal(context.pages().length, 1);
    assert.deepEqual(rejected, [400]);
    assert.match(await page.title(), /本机临时演示/);
    assert.ok(await page.getByText('本机临时演示', { exact: true }).isVisible());
    assert.match(await page.locator('#preview-note').textContent(), /12 小时.*未调用 AI/);
    assert.match(await page.locator('#report footer').textContent(), /停止临时店铺和代理并清理记录/);
    assert.equal(await page.locator('#analysis-source').textContent(), '本地分析');
    assert.equal(await page.locator('#review').isVisible(), false);
    assert.equal(await page.locator('li').count(), 1);
    assert.equal(await page.locator('li small').textContent(), 'HTTP 400');
    assert.equal(await page.locator('#request').textContent(), '1');
    const { advise } = await import('../advisor/index.mjs');
    const defense = base + '/api/revive/defense?hours=24';
    const original = await context.request.get(defense, { maxRedirects: 0 });
    assert.equal(original.status(), 200);
    const feed = await original.json();
    assert.equal(Object.hasOwn(feed, 'analysis'), false);
    assert.equal(feed.total, 1);
    assert.equal(feed.counts.request, 1);
    assert.equal(await page.locator('li').getAttribute('data-event'), String(feed.latest[0].id));
    const expected = await advise(feed);
    for (const key of ['impact', 'next', 'evidence']) {
      assert.equal(await page.locator('#analysis-' + key).textContent(), expected[key]);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (shots) await page.screenshot({ path: join(shots, mobile ? 'phone.png' : 'desktop.png'), fullPage: true });

    const six = page.getByRole('button', { name: '近 6 小时' });
    if (mobile) await six.tap();
    else await six.click();
    await page.locator('#analysis-evidence').filter({ hasText: '近6小时' }).waitFor();
    await page.reload();
    await page.locator('#analysis-evidence').filter({ hasText: '近24小时' }).waitFor();
    assert.match(await page.title(), /本机临时演示/);
    assert.equal((await lab.agent.command('status')).totals.blocked, 1);
    assert.deepEqual(rejected, [400]);

    await context.clearCookies();
    const denied = await page.evaluate(async url => {
      const response = await fetch(url, { redirect: 'error', cache: 'no-store' });
      return [response.status, Object.keys(await response.json())];
    }, defense);
    assert.deepEqual(denied, [401, ['error']]);
    await page.click('#refresh');
    await page.getByText('店主登录已失效').waitFor();
    assert.equal(await page.locator('#analysis').isVisible(), false);
    assert.equal(await page.locator('#events').textContent(), '');
    for (const key of ['impact', 'next', 'evidence']) {
      assert.equal(await page.locator('#analysis-' + key).textContent(), '');
    }
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  });
}
