'use strict';
const { chromium } = require('playwright');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { once } = require('node:events');

const assets = new Map([
  ['/revive', 'index.html'], ['/revive/app.css', 'app.css'], ['/revive/app.js', 'app.js']
].map(([path, file]) => [path, readFileSync(join(__dirname, file))]));

// Intercept only this tab's three static responses. Keep the real status,
// CSP and cache headers, the original shop tab and every API request intact.
async function openConsole(context, agent) {
  const page = await context.newPage();
  await page.route(url => url.origin === agent.url && assets.has(url.pathname), async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    if (response.status() !== 200) return route.fulfill({ response });
    const body = assets.get(new URL(route.request().url()).pathname);
    await route.fulfill({ response, body, headers: { ...response.headers(), 'content-length': String(body.length) } });
  });
  await page.goto(agent.url + '/revive');
  return page;
}

async function openLab({ headless = true, mobile = false } = {}) {
  const { startLab } = await import('../standalone/lab.mjs');
  const lab = await startLab();
  let browser;
  async function close() {
    try { await browser?.close(); } finally { await lab.close(); }
  }
  try {
    browser = await chromium.launch({ channel: 'msedge', headless });
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : headless ? { width: 1440, height: 950 } : null,
      hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block'
    });
    context.setDefaultTimeout(12000);
    await context.route('**/*', route => new URL(route.request().url()).origin === lab.agent.url
      ? route.continue() : route.abort());
    const shop = await context.newPage();
    await shop.goto(lab.agent.url + '/revive');
    const account = { name: '本地验证店主', password: randomUUID() };
    await shop.fill('#setup [name=key]', lab.store.setup);
    await shop.fill('#setup [name=name]', account.name);
    await shop.fill('#setup [name=password]', account.password);
    await shop.click('#setup button');
    await shop.waitForSelector('[data-a=logout]');
    return { lab, browser, context, shop, account, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function preview() {
  const { browser, lab, context, close } = await openLab({ headless: false });
  try {
    await openConsole(context, lab.agent);
    console.log('Revive 本机预览 · 第一页为临时测试店铺，第二页为只读控制台。');
    console.log('本次已使用虚构店主登录。请勿输入真实信息，关闭整个预览窗口结束。');
    while (browser.isConnected() && context.pages().length) await once(context.pages()[0], 'close');
  } finally {
    await close();
  }
}

module.exports = { openLab, openConsole };
if (require.main === module) preview().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
