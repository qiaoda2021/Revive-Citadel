'use strict';
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

// Each case gets an empty profile. Only the local single-file build may load.
async function openWorkspace(t, {width = 1440, height = 960, lang = 'zh'} = {}) {
  const browser = await chromium.launch({channel: 'msedge'});
  const errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, [], 'Unexpected browser errors or network requests');
  });
  const context = await browser.newContext({viewport: {width, height}, serviceWorkers: 'block'});
  context.setDefaultTimeout(6000);
  context.on('page', tab => tab.on('pageerror', e => errors.push(e.message)));
  context.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 350)); });
  await context.route(/^https?:/i, route => {
    errors.push('Unexpected request to ' + new URL(route.request().url()).origin);
    return route.abort();
  });
  const page = await context.newPage();
  const url = pathToFileURL(join(__dirname, 'preview', 'revive.html'));
  if (lang === 'en') url.searchParams.set('lang', 'en');
  await page.goto(url.href);
  await page.locator('.wb-task').waitFor();
  return page;
}

module.exports = {openWorkspace};
