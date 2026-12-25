'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const origin='https://39.109.58.35';
const expectedHome='a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70';
const expectedDesk='f2d12380265564af863d10ad49d374871e3824be7d9029780ebd6432a737a6f5';
const hash=b=>createHash('sha256').update(b).digest('hex');
const config=readFileSync(join(__dirname,'https.conf'));
assert.equal(hash(config),'2250d0aa09de82afe9630aacb0c20a97a8a74de641a9362437f119356b8ac8d9');
const csp=config.toString().match(/add_header Content-Security-Policy "([^"]+)"/)[1];
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
   const page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:'block'});
   page.setDefaultTimeout(10000);
   page.setDefaultNavigationTimeout(90000);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,220))});
   await page.route('**/*',route=>{
     const url=new URL(route.request().url());
     if(url.origin===origin && ['/','/revive','/favicon.ico'].includes(url.pathname) && route.request().method()==='GET')return route.continue();
     errors.push('Unexpected request: '+url.origin);
     return route.abort();
   });
   async function check(path,expected){
     const r=await page.goto(origin+path);
     assert.equal(r.status(),200);
     assert.equal(r.url(),origin+path);
     assert.equal(hash(await r.body()),expected);
     assert.equal(r.headers()['content-security-policy'],csp);
     assert.equal(r.headers()['x-content-type-options'],'nosniff');
     assert.equal(r.headers()['cache-control'],'no-cache');
     const tls=await r.securityDetails();
     assert.ok(tls && tls.validTo*1000>Date.now());
     console.log(path,200,expected,'CSP OK',tls.protocol,new Date(tls.validTo*1000).toISOString());
   }
   await check('/',expectedHome);
   await check('/revive',expectedDesk);
   assert.match(await page.innerText('main h1'),/安全总览/);
   await page.click('.wb-task [data-act=wb-show]');
   assert.equal(await page.locator('.wb-tests .ok').count(),3);
   await page.click('[data-act=wb-approve]');
   await page.check('#wb-fault');
   await page.click('[data-act=wb-commit]');
   assert.match(await page.innerText('dialog'),/已恢复发布前的状态/);
   await page.keyboard.press('Escape');
   await page.click('.wb-side [data-act=wb-nav][data-v="12"]');
   assert.deepEqual(await page.locator('.ct-metrics strong').allTextContents(),['12,486','128','1.03%']);
   await page.click('.wb-side [data-act=wb-nav][data-v="8"]');
   await page.click('[data-act=ez-check]');
   assert.match(await page.innerText('#ez-verdict'),/先别/);
   console.log('Chinese overview, demo rollback, traffic and text check OK');
   await page.setViewportSize({width:320,height:700});
   await check('/revive?lang=en',expectedDesk);
   assert.match(await page.innerText('main h1'),/Security overview/);
   assert.equal(await page.locator('[data-act=wb-report]').isVisible(),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.click('[data-act=wb-report]');
   assert.match(await page.innerText('dialog'),/Export a report/);
   assert.deepEqual(errors,[]);
   console.log('English mobile overview, export dialog and browser console OK');
 }finally{await browser.close()}
})();
