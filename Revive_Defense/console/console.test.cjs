'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openLab, openConsole } = require('./preview.cjs');

const shots = process.env.REVIVE_CONSOLE_SHOTS === '1'
  ? mkdtempSync(join(tmpdir(), 'revive-console-')) : null;
if (shots) console.log('本次临时截图目录', shots);
const defense = '/api/revive/defense?hours=24';
const singleBlock = async agent => {
  const reply = await fetch(agent.url + '/api/revive/state?hours=12');
  assert.equal(reply.status, 400);
  await reply.text();
};
async function setup(t, options) {
  const instance = await openLab(options);
  t.after(instance.close);
  const errors = [], calls = [];
  const { context, lab, shop } = instance;
  context.on('weberror', error => errors.push(error.error().message));
  context.on('request', request => {
    const url = new URL(request.url());
    if (request.frame().page() !== shop && url.pathname.startsWith('/api/')) {
      calls.push(request.method() + ' ' + url.pathname + url.search);
    }
  });
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.ok(calls.every(path => /^GET \/api\/revive\/(session|defense\?hours=(6|24))$/.test(path)), calls.join(', '));
  });
  const page = await openConsole(context, lab.agent);
  await page.locator('#empty').waitFor();
  return { ...instance, page, calls, base: lab.agent.url };
}
async function checkPrivacy(page) {
  assert.equal(await page.locator('#report').isVisible(), false);
  assert.equal(await page.locator('[data-event]').count(), 0);
  assert.equal(await page.locator('#request').textContent(), '');
  assert.equal(await page.locator('#impact').textContent(), '');
}

test('Edge 桌面和手机 · 实际拦截、自动更新、时段切换和布局', async t => {
  const { lab, context, base, page, calls } = await setup(t);
  assert.equal(page.url(), base + '/revive');
  assert.equal(await page.locator('form').count(), 0);
  assert.equal(await page.locator('#request').textContent(), '0');
  await singleBlock(lab.agent);
  await page.getByText('HTTP 400').waitFor();
  const api = await context.request.get(base + defense);
  const data = await api.json();
  assert.equal(data.total, 1);
  assert.equal(await page.locator('#request').textContent(), String(data.counts.request));
  assert.equal(await page.locator('li').getAttribute('data-event'), String(data.latest[0].id));
  assert.equal(await page.locator('#profile').textContent(), '标准防护');
  assert.ok(calls.filter(url => url.endsWith('hours=24')).length >= 2);
  await page.getByRole('button', { name: '近 6 小时' }).click();
  await page.getByText('HTTP 400').waitFor();
  assert.ok(calls.at(-1).endsWith('hours=6'));
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.scroll,.metrics,.row,.banner,.actions')].every(el => el.scrollWidth <= el.clientWidth)), String(width));
    if (width >= 768) assert.ok(await page.evaluate(() =>
      [...document.querySelector('.labels').children].every((label, index) =>
        label.getBoundingClientRect().left === document.querySelector('li').children[index].getBoundingClientRect().left)));
    if (shots) await page.screenshot({ path: join(shots, width + '.png'), fullPage: true });
  }
  await page.getByRole('button', { name: '近 24 小时' }).click();
  await page.getByText('HTTP 400').waitFor();
  assert.ok(calls.at(-1).endsWith('hours=24'));
  const content = await page.locator('body').textContent();
  assert.doesNotMatch(content, /本地验证店主|\/api\/|127\.0\.0\.1|revive_lab_/);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  assert.equal((await lab.agent.command('status')).totals.blocked, 1);
});

test('Edge · 顾客与匿名访问被服务端拒绝，原店铺退出后清除明细，重新登录恢复', async t => {
  const { lab, context, base, page, shop, account, calls } = await setup(t);
  await singleBlock(lab.agent);
  await page.click('#refresh');
  await page.getByText('HTTP 400').waitFor();
  await shop.click('[data-a=logout]');
  await shop.waitForSelector('#login');
  await page.getByText('店主登录已失效').waitFor();
  await checkPrivacy(page);
  assert.equal((await context.request.get(base + defense)).status(), 401);
  calls.length = 0;
  await page.reload();
  await page.getByText('请先登录店主账号').waitFor();
  await checkPrivacy(page);
  await shop.click('a[href="#register"]');
  await shop.fill('#register [name=name]', '本地验证顾客');
  await shop.fill('#register [name=password]', randomUUID());
  await shop.click('#register button');
  await shop.waitForSelector('[data-a=logout]');
  assert.equal((await context.request.get(base + defense)).status(), 403);
  await page.click('#retry');
  await page.getByText('仅店主可查看防护记录').waitFor();
  await checkPrivacy(page);
  assert.ok(calls.every(url => url.endsWith('/session')));
  await shop.click('[data-a=logout]');
  await shop.fill('#login [name=name]', account.name);
  await shop.fill('#login [name=password]', account.password);
  await shop.click('#login button');
  await shop.waitForSelector('[data-a=logout]');
  await page.click('#retry');
  await page.getByText('HTTP 400').waitFor();
  assert.equal(await page.locator('li').count(), 1);
});

test('Edge · 断线重试、跨时段响应、会话过期均不显示过时或虚假记录', async t => {
  const { page, lab, base, context } = await setup(t);
  await singleBlock(lab.agent);
  await page.click('#refresh');
  await page.getByText('HTTP 400').waitFor();
  await context.setOffline(true);
  await page.click('#refresh');
  await page.getByText(/同步中断/).waitFor();
  await checkPrivacy(page);
  await context.setOffline(false);
  await page.getByText('HTTP 400').waitFor();
  // Hand back a real report for the wrong window, then retry the correct one.
  await page.route(base + '/api/revive/defense?hours=6', async route => {
    const reply = await context.request.get(base + defense);
    await route.fulfill({ response: reply });
  }, { times: 1 });
  await page.click('[data-hours="6"]');
  await page.getByText(/同步中断/).waitFor();
  await checkPrivacy(page);
  await page.click('#retry');
  await page.getByText('HTTP 400').waitFor();
  assert.equal(await page.locator('[data-hours="6"]').getAttribute('aria-pressed'), 'true');
  // A slow 24-hour read must not overwrite the subsequent 6-hour selection.
  const ready = Promise.withResolvers(), release = Promise.withResolvers(), done = Promise.withResolvers();
  await page.route(base + defense, async route => {
    const reply = await context.request.get(base + defense);
    ready.resolve();
    await release.promise;
    await route.fulfill({ response: reply });
    done.resolve();
  }, { times: 1 });
  await page.click('[data-hours="24"]');
  await ready.promise;
  await page.click('[data-hours="6"]');
  await page.getByText('HTTP 400').waitFor();
  release.resolve();
  await done.promise;
  assert.equal(await page.locator('[data-hours="6"]').getAttribute('aria-pressed'), 'true');
  // Expire the cookie after the session check but before the protected read.
  await page.route(base + defense, async route => {
    await context.clearCookies();
    await route.fulfill({ response: await context.request.get(base + defense) });
  }, { times: 1 });
  await page.click('[data-hours="24"]');
  await page.getByText('店主登录已失效').waitFor();
  await checkPrivacy(page);
});

test('Edge 手机触控 · 关页后仍有拦截，重开可查，店铺中断后不误报', async t => {
  const { lab, context, page } = await setup(t, { mobile: true });
  await page.close();
  await singleBlock(lab.agent);
  const mobile = await openConsole(context, lab.agent);
  await mobile.getByText('HTTP 400').waitFor();
  await mobile.getByRole('button', { name: '近 6 小时' }).tap();
  await mobile.getByText('HTTP 400').waitFor();
  assert.equal(await mobile.locator('[data-hours="6"]').getAttribute('aria-pressed'), 'true');
  assert.ok(await mobile.evaluate(() => innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth));
  if (shots) await mobile.screenshot({ path: join(shots, 'touch.png'), fullPage: true });
  await lab.store.close();
  await mobile.locator('#refresh').tap();
  await mobile.getByText(/同步中断/).waitFor();
  await checkPrivacy(mobile);
  assert.equal((await lab.agent.command('status')).totals.blocked, 1);
});
