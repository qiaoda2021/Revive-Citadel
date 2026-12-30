'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {join}=require('node:path');

test('Edge · 网关趋势独立刷新，隐藏过期与无效样本，不重置店主筛选',async t=>{
  const {workspace}=await import('./server.mjs');
  const {protect}=await import('../../Revive_Defense/defend.mjs');
  const app=workspace({interval:0,ai:{}});
  protect(app);
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  t.after(()=>new Promise(done=>{app.server.close(done);app.server.closeAllConnections()}));
  const origin='http://127.0.0.1:'+app.server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:960},colorScheme:'light'});
  const errors=[];
  t.after(async()=>{await browser.close();assert.deepEqual(errors,[])});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.text().includes('Content Security Policy'))errors.push(m.text())});
  await page.context().route('**/*',r=>{
    if(new URL(r.request().url()).origin===origin)return r.continue();
    errors.push('Unexpected external request');
    return r.abort();
  });
  await page.addInitScript(()=>{
    const interval=window.setInterval.bind(window),timeout=window.setTimeout.bind(window);
    window.setInterval=(fn,ms,...args)=>{
      if(ms===5000){window.poll=fn;return 0}
      if(ms===15000)return 0;
      return interval(fn,ms,...args);
    };
    window.setTimeout=(fn,ms,...args)=>{
      if(ms===20000){window.expire=fn;return 0}
      return timeout(fn,ms,...args);
    };
  });
  const samples=[[20,1,0],[48,5,1],[35,2,0],[64,18,3],[42,4,1],[28,2,0]];
  const pulse={seconds:60,step:10,active:3,uptimeSeconds:3770,
    buckets:samples.map(([received,blocked,serverErrors])=>({received,blocked,serverErrors}))};
  // Keep the first, real owner history fixed while changing only the optional snapshot.
  let history,payload=pulse,status=200,requests=0;
  await page.route(origin+'/api/revive/defense?*',async r=>{
    requests++;
    history??=await (await r.fetch()).json();
    await r.fulfill({status,json:status===200?{...history,pulse:payload}:{}});
  });
  await page.goto(origin+'/revive#traffic');
  await page.fill('#setup [name=key]',app.auth.setupKey);
  await page.fill('#setup [name=name]','纸鹤文具');
  await page.fill('#setup [name=password]',randomUUID());
  await page.click('#setup button');
  const feed=page.locator('#defense-feed'),panel=feed.locator('.gateway-pulse');
  const totals=()=>panel.locator('strong').allTextContents();
  const poll=async (sample,code=200)=>{
    payload=sample;status=code;
    const before=requests;
    await page.evaluate(()=>window.poll());
    await page.waitForFunction(()=>!document.querySelector('#defense-feed').dataset.loading);
    assert.equal(requests,before+1);
  };
  await panel.getByRole('heading',{name:'网关近一分钟'}).waitFor();
  assert.deepEqual(await totals(),['237','32','5']);
  assert.equal(await panel.getByRole('img').count(),3);
  assert.match(await panel.getByRole('img').first().getAttribute('aria-label'),/20、48、35、64、42、28/);
  const fit=async (width,colorScheme='light',capture=false)=>{
    await page.setViewportSize({width,height:width<500?880:960});
    await page.emulateMedia({colorScheme});
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('html,main,.card,.gateway-pulse,.pulse-metrics *')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName)),[],width+'px');
    if(process.env.PULSE_PROOF&&capture){
      await page.mouse.move(1,1);
      await page.screenshot({path:join(process.env.PULSE_PROOF,'dashboard-'+width+'.png'),animations:'disabled'});
    }
  };
  await fit(1440,'light',true);
  for(const width of [1061,768,320])await fit(width);
  await fit(390,'dark',true);
  const zero={received:0,blocked:0,serverErrors:0};
  await poll({...pulse,uptimeSeconds:0,buckets:[zero,zero,zero,zero,zero,{...zero,received:1}]});
  assert.match(await panel.innerText(),/不足 1 秒/);
  assert.deepEqual(await panel.locator('.received .pulse-bars span').allTextContents(),['—','—','—','—','—','1']);
  const large={...zero,received:Number.MAX_SAFE_INTEGER};
  await poll({...pulse,buckets:[zero,zero,zero,zero,zero,large]});
  assert.equal((await totals())[0],large.received.toLocaleString('zh-CN'));
  assert.match(await panel.getByRole('img').first().getAttribute('aria-label'),/9007199254740991/);
  for(const width of [320,390,1061,1440])await fit(width);
  const group=feed.getByRole('combobox',{name:'筛选请求类别'});
  await group.selectOption('write');
  await group.focus();
  await poll({...pulse,uptimeSeconds:10,active:1,buckets:[zero,zero,zero,zero,zero,pulse.buckets.at(-1)]});
  assert.deepEqual(await totals(),['28','2','0']);
  assert.deepEqual(await panel.locator('.received .pulse-bars span').allTextContents(),['—','—','—','—','0','28']);
  assert.match(await panel.innerText(),/处理中 1 · 已运行 10 秒/);
  assert.equal(await group.inputValue(),'write');
  assert.ok(await group.evaluate(el=>el===document.activeElement));
  for(const sample of [undefined,{...pulse,step:5},{...pulse,active:-1},{...pulse,uptimeSeconds:0},{...pulse,buckets:[zero]},
    {...pulse,buckets:[...pulse.buckets.slice(1),{...zero,blocked:'<b>123</b>'}]},
    {...pulse,buckets:[...pulse.buckets.slice(1),large]}]){
    await poll(sample);
    assert.equal(await panel.textContent(),'');
    assert.equal(await panel.isVisible(),false);
    assert.equal(await group.inputValue(),'write');
    assert.equal(await feed.locator('.feed-warning').textContent(),'');
  }
  await poll(pulse);
  await page.evaluate(()=>window.expire());
  assert.equal(await panel.textContent(),'');
  assert.match(await feed.innerText(),/数据待刷新/);
  for(const code of [503,404,403]){
    await poll(pulse);
    assert.equal(await panel.isVisible(),true);
    await poll(null,code);
    assert.equal(await panel.textContent(),'');
    assert.equal(await group.isVisible(),code===503);
  }
  await poll(pulse);
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  assert.equal(await panel.textContent(),'');
});
