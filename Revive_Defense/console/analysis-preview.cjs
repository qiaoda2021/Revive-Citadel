'use strict';

const { once } = require('node:events');
const { openLab, openConsole } = require('./preview.cjs');

// Only the isolated browser context opened by openLab uses this adapter.
// Keep the store's real session, HTTP status, policy and historical records.
async function openAnalysisConsole({ context, lab, shop }) {
  const { advise } = await import('../advisor/index.mjs');
  const base = lab.agent.url;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || new URL(shop.url()).origin !== base)
    throw Error('Expected the temporary local store');

  // Setup is complete. From now on the preview only needs local GETs.
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base || request.method() !== 'GET') return route.abort();
    if (url.pathname !== '/api/revive/defense' || !/^\?hours=(6|24)$/.test(url.search))
      return route.fallback();
    let response;
    try {
      response = await route.fetch({ maxRedirects: 0, timeout: 7000 });
      if (response.status() !== 200) return await route.fulfill({ response });
      const feed = await response.json();
      const body = Buffer.from(JSON.stringify({ ...feed, analysis: await advise(feed) }));
      const headers = response.headers();
      delete headers['transfer-encoding'];
      headers['content-length'] = String(body.length);
      await route.fulfill({ response, headers, body });
    } catch {
      await route.abort().catch(() => {});
    } finally {
      await response?.dispose();
    }
  });

  const status = await shop.evaluate(async () => {
    const response = await fetch('/api/revive/state?hours=12', { cache: 'no-store', redirect: 'error' });
    await response.text();
    return response.status;
  });
  if (status !== 400 || (await lab.agent.command('status')).totals.blocked !== 1)
    throw Error('Expected exactly one rejected filter');

  await context.addInitScript(origin => {
    if (location.origin !== origin) return;
    document.addEventListener('DOMContentLoaded', () => {
      document.title = '本机临时演示 · Revive 店主安全控制台';
      const label = document.querySelector('.bar > span:first-of-type');
      if (label) label.textContent = '本机临时演示';
      const footer = document.querySelector('#report footer');
      if (footer) footer.textContent = '仅显示本次演示的脱敏记录。关闭标签页后，程序会停止临时店铺和代理并清理记录。';
      const heading = document.querySelector('.toolbar h1');
      if (!heading) return;
      const note = document.createElement('p');
      note.className = 'sync';
      note.id = 'preview-note';
      note.textContent = '只支持 6 和 24 小时，已拦截 12 小时查询。未调用 AI。';
      heading.parentElement.append(note);
    }, { once: true });
  }, base);

  const page = await openConsole(context, lab.agent);
  await shop.close();
  await page.bringToFront();
  await page.locator('#analysis').waitFor();
  return page;
}

async function main() {
  const instance = await openLab({ headless: false });
  try {
    const page = await openAnalysisConsole(instance);
    console.log('Revive 本机临时演示 · 仅使用虚构店主和本地分析，未连接线上店铺。');
    console.log('关闭控制台标签页后，程序会停止测试店铺并清理本次记录。');
    if (!page.isClosed()) await once(page, 'close');
  } finally {
    await instance.close();
  }
}

module.exports = { openAnalysisConsole };
if (require.main === module) main().catch(() => {
  console.error('本机分析预览未完成。请检查 Edge、Node 24 和 Playwright 是否就绪。');
  process.exitCode = 1;
});
