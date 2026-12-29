'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function open(t,width){
  const {startCenter}=await import('./server.mjs');
  const errors=[],checks=[],actions=[];
  const app=await startCenter({lookup(){errors.push('Unexpected DNS lookup');return []}});
  t.after(()=>app.close());
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height:mobile?844:950},isMobile:mobile,hasTouch:mobile});
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().route('**/*',route=>{
    if(new URL(route.request().url()).origin===app.origin)return route.continue();
    errors.push('Unexpected off-site request');
    return route.abort();
  });
  const url=app.origin+'/api/kit-check';
  page.on('request',req=>{
    if(req.url()===url){
      const headers=req.headers();
      checks.push([req.method(),req.postData()==='{}',!!headers['x-revive-session'],!!headers['x-revive-token']]);
    }
    if(req.url()===app.origin+'/api/action')actions.push(req.postDataJSON().action);
  });
  t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(app.url);
  await page.waitForSelector('#next[data-action=add]');
  assert.equal(await page.isVisible('#kit-check'),false);
  const click=selector=>mobile?page.tap(selector):page.click(selector);
  await click('label:has(#server)');
  const button=page.getByRole('button',{name:'检查本机打包环境',exact:true});
  await button.waitFor();
  assert.deepEqual(checks,[]);
  return {page,button,click,url,checks,actions};
}

for(const width of [1440,390,320])test('接入中心 · 自有服务器可选本机试打包 · '+width,async t=>{
  const {page,button,click,checks,actions}=await open(t,width);
  if(width===1440)await button.press('Enter');
  else await button.tap();
  await page.waitForSelector('#kit-check-status.pass',{timeout:65000});
  assert.deepEqual(checks,[['POST',true,true,true]]);
  assert.deepEqual(actions,[]);
  assert.equal(await page.inputValue('#origin'),'');
  assert.equal(await page.isVisible('#kit-check-list'),false);
  await click('#kit-check-details summary');
  await page.getByText('模拟打包',{exact:true}).waitFor();
  assert.equal(await page.locator('#kit-check-list .fail').count(),0);
  assert.equal(await page.locator('#kit-check-list .pass').count(),5);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.REVIVE_CENTER_SHOTS)await page.screenshot({
    path:join(process.env.REVIVE_CENTER_SHOTS,'kit-'+width+'.png'),fullPage:true,animations:'disabled'
  });
  await click('#reset');
  await click('#confirm-reset');
  await page.waitForSelector('input#demo:checked');
  assert.equal(await page.textContent('#kit-check-list'),'');
  assert.equal(await page.textContent('#kit-check-status'),'');
  assert.deepEqual(actions,['reset']);
});

test('本机预检保留输入，拒绝重复点击，切换后忽略旧结果，断线可重试，过期清屏',async t=>{
  const {page,button,click,url,checks,actions}=await open(t,390);
  await page.fill('#name','纸鹤文具店');
  await page.fill('#origin','shop.revive.example.edu');
  const delay=Promise.withResolvers();
  const failed={ok:false,checks:[{title:'系统归档工具',detail:'请检查系统自带的 tar 是否可用。',passed:false}]};
  let count=0;
  await page.route(url,async route=>{
    switch(++count){
      case 1: await delay.promise;return route.fulfill({json:failed});
      case 2: return route.abort();
      case 3: return route.fulfill({status:500,json:{error:'private-error'}});
      case 4: return route.fulfill({json:{...failed,ok:true}});
      case 5: return route.fulfill({json:failed});
      default: return route.fulfill({status:401,json:{error:'private-error'}});
    }
  });
  await button.tap();
  await page.waitForSelector('#kit-check:disabled');
  await button.evaluate(el=>el.click());
  await click('label:has(#demo)');
  await click('label:has(#server)');
  const handled=page.waitForEvent('requestfinished',req=>req.url()===url);
  delay.resolve();
  await handled;
  assert.equal(await page.textContent('#kit-check-status'),'');
  assert.equal(checks.length,1);
  for(let i=0;i<3;i++){
    await button.tap();
    await page.waitForSelector('#kit-check-status.fail');
    assert.match(await page.textContent('#kit-check-status'),/重试/);
    assert.equal(await page.isVisible('#kit-check-details'),false);
  }
  await button.tap();
  await page.waitForSelector('#kit-check-list .fail');
  assert.match(await page.innerText('#kit-check-list'),/tar/);
  assert.equal(await page.inputValue('#name'),'纸鹤文具店');
  assert.equal(await page.inputValue('#origin'),'shop.revive.example.edu');
  assert.equal(await page.isEnabled('#next'),true);
  assert.deepEqual(actions,[]);
  await button.tap();
  await page.waitForSelector('#gate');
  assert.equal(await page.inputValue('#name'),'');
  assert.equal(await page.inputValue('#origin'),'');
  assert.equal(await page.textContent('#kit-check-list'),'');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('revive.center.session')),null);
  assert.doesNotMatch(await page.textContent('body'),/private-error/);
  assert.deepEqual(checks,Array(6).fill(['POST',true,true,true]));
});
