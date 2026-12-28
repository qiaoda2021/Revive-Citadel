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
async function setup(t, { mockReview = false, ...options } = {}) {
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
    assert.ok(calls.every(path => /^GET \/api\/revive\/(session|defense\?hours=(6|24))$/.test(path) ||
      (mockReview && path === 'POST /api/revive/defense-review')), calls.join(', '));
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
  assert.equal(await page.locator('#analysis').isVisible(), false);
  for (const id of ['analysis-impact', 'analysis-next', 'analysis-evidence', 'analysis-source', 'review-status'])
    assert.equal(await page.locator('#' + id).textContent(), '');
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

// Review scenarios use only in-browser fixtures on the temporary lab origin.
// The real store is offline from all external models throughout these tests.
const local = { source: 'local', impact: '部分请求未到达店铺。', next: '核对顾客反馈的时间。', evidence: '请求校验 1 次。' };
const aiResult = { source: 'ai', impact: '复核结果仅供参考。', next: '先检查店铺入口。', evidence: '本时段仅有请求校验记录。' };
async function analysisFixture(t, mobile = false) {
  const { page, base, calls } = await setup(t, { mobile, mockReview: true });
  const button = page.getByRole('button', { name: '用 AI 复核' });
  const posts = [];
  const state = { owner: 7, ai: true, total: 1, truncated: false, id: 31, analysis: local,
    respond: route => route.fulfill({ json: { analysis: aiResult } }) };
  const at = Date.now();
  let now = at;
  await page.route(base + '/api/revive/session', route => route.fulfill({
    headers: { 'X-Revive-Defense': '1' },
    json: { user: state.owner ? { role: 'owner', id: state.owner } : null, ai: state.ai }
  }));
  await page.route(url => url.origin === base && url.pathname === '/api/revive/defense', async route => {
    const hours = Number(new URL(route.request().url()).searchParams.get('hours'));
    const { total, id, truncated, analysis } = state;
    const json = { profile: 'normal', hours, truncated, total, analysis, now: now += 5000,
      counts: { request: total, egress: 0, rate: 0, busy: 0, capacity: 0, cooldown: 0, concurrency: 0 },
      latest: total ? [{ at, id, group: 'invalid', kind: 'request', status: 400, version: 1 }] : [] };
    if (state.pauseRead) {
      state.pauseRead.ready.resolve();
      await state.pauseRead.release.promise;
    }
    await route.fulfill({ json });
  });
  await page.route(base + '/api/revive/defense-review', route => {
    const request = route.request();
    const headers = request.headers();
    posts.push({ method: request.method(), body: request.postDataJSON(), type: headers['content-type'],
      user: headers['x-revive-user'], origin: headers.origin });
    return state.respond(route);
  });
  async function update(poll = false) {
    const previous = await page.locator('#synced').getAttribute('datetime');
    if (!poll) await page.click('#refresh');
    await page.waitForFunction(old => {
      const next = document.getElementById('synced').getAttribute('datetime');
      return next && next !== old;
    }, previous);
  }
  return { page, base, calls, button, state, posts, update };
}

test('Edge · 分析按需出现，只有主动复核发送最少字段，同一批记录轮询保留结果', async t => {
  const { page, base, state, posts, calls, button, update } = await analysisFixture(t);
  const panel = page.locator('#analysis');
  for (const analysis of [undefined, aiResult, { ...local, impact: 1 }, { ...local, next: ' ' },
    { ...local, evidence: '长'.repeat(301) }]) {
    state.analysis = analysis;
    await update();
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.locator('#request').textContent(), '1');
  }
  state.analysis = local;
  for (const [ai, total, truncated] of [[false, 1, false], ['true', 1, false], [true, 0, false], [true, 1, true]]) {
    Object.assign(state, { ai, total, truncated });
    await update();
    assert.ok(await panel.isVisible());
    assert.equal(await button.isVisible(), false);
  }
  state.truncated = false;
  await update();
  await button.waitFor();
  assert.match(await page.locator('#review-privacy').textContent(), /分类统计.*DeepSeek.*不会更改防护策略/);
  assert.deepEqual(posts, []);
  await button.click();
  await page.getByText(aiResult.impact).waitFor();
  assert.deepEqual(posts, [{ method: 'POST', origin: base, type: 'application/json', user: '7',
    body: { hours: 24, latestId: 31, total: 1 } }]);
  state.analysis = { ...local, evidence: '前一时段的统计已滚动。' };
  await update(true);
  assert.equal(await page.locator('#analysis-next').textContent(), aiResult.next);
  assert.equal(await page.locator('#analysis-source').getAttribute('data-source'), 'ai');
  assert.equal(await page.locator('#analysis-evidence').textContent(), state.analysis.evidence);
  assert.equal(calls.filter(x => x.startsWith('POST')).length, 1);
  state.id++;
  await update();
  assert.equal(await page.locator('#analysis-impact').textContent(), local.impact);
  await page.click('[data-hours="6"]');
  await button.click();
  await page.getByText(aiResult.impact).waitFor();
  assert.deepEqual(posts[1].body, { hours: 6, latestId: 32, total: 1 });
  state.ai = false;
  await update();
  assert.equal(await button.isVisible(), false);
  assert.equal(await page.locator('#analysis-next').textContent(), local.next);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

test('Edge 手机 · 复核限额、过期、服务异常和本地回退，纯文本与窄屏布局', async t => {
  const { page, state, button, update, posts } = await analysisFixture(t, true);
  const literal = '<strong>只显示文字</strong>' + 'A'.repeat(180);
  state.analysis = { ...local, impact: literal };
  await update();
  assert.equal(await page.locator('#analysis-impact').textContent(), literal);
  assert.equal(await page.locator('#analysis-impact *').count(), 0);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('#analysis,#analysis dd,#review-options,#review')].every(el => el.scrollWidth <= el.clientWidth)), String(width));
    if (width <= 390) assert.ok((await button.boundingBox()).height >= 44);
  }
  const status = page.locator('#review-status');
  for (const [code, message] of [[429, /上限/], [500, /暂时无法/], [200, /暂时无法/], [409, /记录已变化/]]) {
    state.respond = route => route.fulfill({ status: code, json: { error: '不可展示的内部错误',
      analysis: { ...aiResult, source: 'unsupported', impact: '不可展示的内部错误' } } });
    await button.tap();
    await page.waitForFunction(() => document.querySelector('#review-status').textContent !== '正在复核分类统计…'
      && document.querySelector('#review-status').textContent.length > 0);
    assert.match(await status.textContent(), message);
    assert.equal(await page.locator('#analysis-impact').textContent(), literal);
    assert.doesNotMatch(await page.locator('body').textContent(), /不可展示的内部错误/);
  }
  assert.ok(await button.isDisabled());
  await update();
  assert.ok(await button.isEnabled());
  for (const source of ['fallback', 'local']) {
    const result = { ...local, source, next: '使用本地建议 ' + source };
    state.respond = route => route.fulfill({ json: { analysis: result } });
    await button.tap();
    await page.getByText(result.next).waitFor();
    assert.equal(await page.locator('#analysis-source').textContent(), '本地分析');
    assert.match(await status.textContent(), /未完成/);
    state.analysis = { ...local, evidence: '新统计依据 ' + source };
    await update();
    assert.equal(await page.locator('#analysis-next').textContent(), result.next);
    assert.equal(await page.locator('#analysis-source').getAttribute('data-source'), source);
    assert.equal(await page.locator('#analysis-evidence').textContent(), state.analysis.evidence);
  }
  assert.equal(posts.length, 6);
});

test('Edge · 时段、记录和身份变化取消旧复核，拒绝访问立即清屏', async t => {
  const { page, state, button, update, posts } = await analysisFixture(t);
  await update();
  const impact = page.locator('#analysis-impact');
  for (const change of ['period', 'event', 'owner', 'logout']) {
    const ready = Promise.withResolvers(), release = Promise.withResolvers(), done = Promise.withResolvers();
    state.respond = async route => {
      ready.resolve();
      await release.promise;
      await route.fulfill({ json: { analysis: aiResult } });
      done.resolve();
    };
    await button.click();
    await ready.promise;
    assert.ok(await button.isDisabled());
    if (change === 'period') {
      await update();
      assert.ok(await button.isDisabled());
      await page.click('[data-hours="6"]');
      await button.waitFor();
    } else if (change === 'event') {
      state.id++;
      await update();
    } else if (change === 'owner') {
      state.owner++;
      state.pauseRead = { ready: Promise.withResolvers(), release: Promise.withResolvers() };
      await page.click('#refresh');
      await state.pauseRead.ready.promise;
      await checkPrivacy(page);
      state.pauseRead.release.resolve();
      await button.waitFor();
      delete state.pauseRead;
    } else {
      state.owner = null;
      await page.click('#refresh');
      await page.getByText('店主登录已失效').waitFor();
    }
    release.resolve();
    await done.promise;
    if (state.owner) {
      assert.equal(await impact.textContent(), local.impact);
      assert.ok(await button.isEnabled());
    } else await checkPrivacy(page);
  }
  assert.equal(posts[3].user, '8');
  for (const code of [401, 403]) {
    state.owner = 9;
    state.respond = route => route.fulfill({ status: code, json: { analysis: aiResult } });
    await page.click('#retry');
    await button.click();
    await page.getByText(code === 401 ? '店主登录已失效' : '仅店主可查看防护记录').waitFor();
    await checkPrivacy(page);
  }
  assert.equal(posts.length, 6);
});
