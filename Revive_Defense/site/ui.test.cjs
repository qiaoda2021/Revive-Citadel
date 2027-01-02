'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {chromium} = require('playwright');

const shots = process.env.REVIVE_SITE_SHOTS === '1' ? mkdtempSync(join(tmpdir(), 'revive-site-')) : null;
if (shots) console.log('本次截图目录',shots);

async function open(t, mobile = false, dynamic = false) {
  const {startTrial} = await import('./trial.mjs');
  const {startDynamicTrial} = await import('./dynamic-trial.mjs');
  const app = await (dynamic ? startDynamicTrial : startTrial)();
  t.after(app.close);
  const browser = await chromium.launch({channel:'msedge',headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:mobile ? 320 : 1440,height:900},
    isMobile:mobile,hasTouch:mobile,locale:'zh-CN'});
  const base = 'http://127.0.0.1:' + app.consolePort;
  const issues = [];
  page.on('pageerror', e => issues.push(e.message));
  page.on('request', req => {
    if (new URL(req.url()).origin !== base || req.url().includes(app.accessCode) ||
        req.method() !== 'GET' || req.headers().cookie) issues.push('非预期请求或凭据外传');
  });
  t.after(() => assert.deepEqual(issues,[]));
  await page.goto(base + '/revive');
  const unlock = async (value = app.accessCode) => {
    await page.fill('#code',value);
    if (mobile) await page.tap('#unlock');
    else await page.press('#code','Enter');
  };
  return {app,page,unlock};
}

test('动态站点的业务拒绝、越权和响应字段分别展示，刷新与退出不丢失隐私边界', async t => {
  for (const mobile of [false,true]) {
    const {app,page,unlock} = await open(t,mobile,true);
    await unlock();
    await page.waitForSelector('#events li[data-reason="fields"]');
    assert.match(await page.textContent('#scope'),/API/);
    assert.deepEqual(await page.locator('#passed,#blocked,#failure,#business').allTextContents(),['3','3','0','1']);
    assert.equal(await page.locator('#events li').count(),4);
    assert.equal(await page.locator('li[data-reason="fields"] code').textContent(),'GET /updates');
    assert.ok((await page.locator('li[data-reason="access"] code').allTextContents()).includes('POST /publish'));
    assert.equal(await page.isVisible('#pending'),false);
    assert.ok(!(await page.content()).includes('trial-private-detail'));
    assert.ok(!(await page.content()).includes(app.accessCode));
    for (const width of mobile ? [320,390] : [1440,1024,768]) {
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
      if (shots && [1440,320].includes(width))
        await page.screenshot({path:join(shots,'api-' + width + '.png'),fullPage:true});
    }
    await app.exercise();
    await page.locator('[data-hours="6"]').click();
    await page.waitForFunction(() => document.querySelector('#business').textContent === '2');
    assert.equal(await page.textContent('#blocked'),'6');
    await page.click('#logout');
    assert.equal(await page.textContent('#business'),'');
    assert.equal(await page.locator('#events li').count(),0);
    await page.close();
  }
});

test('店主在桌面和手机解锁，识别隔离拦截，切换时段、退出并清除记录', async t => {
  for (const mobile of [false,true]) {
    const {app,page,unlock} = await open(t,mobile);
    await unlock('x'.repeat(43));
    await page.waitForFunction(() => document.querySelector('#message').textContent.includes('无效'));
    assert.equal(await page.isVisible('#view'),false);
    await unlock();
    await page.waitForSelector('#events li[data-kind="integrity"]');
    assert.equal(await page.locator('#events em').textContent(),'该路径随后校验通过');
    assert.deepEqual(await page.locator('#passed,#blocked,#failure').allTextContents(),['2','2','0']);
    assert.equal(await page.textContent('#mode'),'隔离演练');
    assert.equal(await page.locator('#events li').count(),2);
    assert.equal(await page.inputValue('#code'),'');
    assert.ok(!(await page.content()).includes(app.accessCode));
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length),0);
    for (const width of mobile ? [320,390] : [1440,1024,768]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(() => window.scrollTo(0,0));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
      if (shots && [1440,320].includes(width))
        await page.screenshot({path:join(shots,'site-' + width + '.png'),fullPage:true});
    }
    const six = page.waitForResponse(r => r.url().endsWith('site?hours=6') && r.status() === 200);
    await page.locator('[data-hours="6"]').click();
    await six;
    await page.waitForSelector('#report');
    assert.equal(await page.getAttribute('[data-hours="6"]','aria-pressed'),'true');
    await page.click('#logout');
    assert.equal(await page.isVisible('#view'),false);
    assert.equal(await page.locator('#events li').count(),0);
    assert.equal(await page.textContent('#impact'),'');
    assert.equal(await page.getAttribute('[data-hours="24"]','aria-pressed'),'true');
    await page.close();
  }
});

test('关闭页面仍检查网站，前台自动更新，断线清屏并恢复，凭据失效重新上锁', async t => {
  const {app,page,unlock} = await open(t);
  await unlock();
  const waitForCount = n => page.waitForFunction(n => document.querySelector('#blocked').textContent === n,n,
    {timeout:12000});
  await waitForCount('2');
  await page.goto('about:blank');
  await app.exercise();
  await page.goBack();
  await page.waitForSelector('#gate');
  await unlock();
  await waitForCount('4');
  await app.exercise();
  await waitForCount('6');
  const api = '**/api/revive/site?hours=*';
  await page.route(api, route => route.abort(), {times:1});
  await page.click('#refresh');
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('中断'));
  assert.equal(await page.locator('#events li').count(),0);
  await waitForCount('6');
  await page.route(api, route => route.fulfill({status:401}), {times:1});
  await page.click('#refresh');
  await page.waitForSelector('#gate');
  assert.equal(await page.locator('#events li').count(),0);
  assert.equal(await page.textContent('#origin'),'');
});
