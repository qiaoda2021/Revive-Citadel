'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {mkdtempSync,rmSync}=require('node:fs');
const {once}=require('node:events');

async function open(t,guarded){
  const {workspace}=await import('./server.mjs');
  const app=workspace({interval:0,ai:{}});
  let dir;
  if(guarded){
    const {createHistory}=await import('../../Revive_Defense/history.mjs');
    const {protect}=await import('../../Revive_Defense/defend.mjs');
    dir=mkdtempSync(join(tmpdir(),'revive-overview-'));
    const historyFile=join(dir,'history.sqlite');
    const history=createHistory(historyFile);
    for(const [minutes,kind,group,status] of [
      [2,'request','invalid',408],[4,'rate','write',429],[9,'egress','read',502],
      [13,'request','invalid',403],[19,'cooldown','account',429],[21,'rate','write',429],
      [430,'request','invalid',400]
    ]){
      assert.ok(history.record({at:Date.now()-minutes*60000,kind,group,status,version:1}));
    }
    history.close();
    protect(app,{historyFile});
  }
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  t.after(async()=>{
    await new Promise(done=>{app.server.close(done);app.server.closeAllConnections()});
    if(dir)rmSync(dir,{recursive:true,force:true});
  });
  const origin='http://127.0.0.1:'+app.server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:960},colorScheme:'light'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.context().route('**/*',route=>{
    if(new URL(route.request().url()).origin===origin)return route.continue();
    errors.push('Unexpected external request');
    return route.abort();
  });
  t.after(async()=>{
    await browser.close();
    assert.deepEqual(errors,[]);
  });
  // Exercise the actual refresh callbacks on demand, without fixed sleeps.
  await page.addInitScript(()=>{
    const interval=window.setInterval.bind(window);
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=(fn,delay,...args)=>{
      if(delay===40000)window.expireOverview=fn;
      return timeout(fn,delay,...args);
    };
    window.setInterval=(fn,delay,...args)=>{
      if(delay===5000||delay===15000){window['tick'+delay]=fn;return 0}
      return interval(fn,delay,...args);
    };
  });
  page.setDefaultTimeout(10000);
  await page.goto(origin+'/revive');
  await page.fill('#setup [name=key]',app.auth.setupKey);
  await page.fill('#setup [name=name]','纸鹤文具');
  await page.fill('#setup [name=password]',randomUUID());
  await page.click('#setup button');
  await page.locator('#defense-overview').waitFor();
  return page;
}

test('店主总览与拦截筛选：实测时段、焦点、同步中断及顾客隔离',async t=>{
  const page=await open(t,true);
  const dashboard=page.locator('#defense-overview');
  const feed=page.locator('#defense-feed');
  const rows=feed.locator('[data-event]');
  const match=feed.locator('.feed-match');
  const snapshot=async name=>{
    if(!process.env.READY_PROOF)return;
    await page.mouse.move(1,1);
    await page.screenshot({path:join(process.env.READY_PROOF,name+'.png'),animations:'disabled'});
  };
  const fit=async width=>{
    await page.setViewportSize({width,height:width<500?880:960});
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('html,main,.card,.feed-metrics button,.feed-list')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className||el.tagName)),[],width+'px');
  };
  await dashboard.getByText(/7 次拦截/).waitFor();
  assert.match(await dashboard.innerText(),/标准防护.*优先核对订单归属/s);
  await snapshot('overview-desktop');
  await fit(320);
  await fit(390);
  await snapshot('overview-mobile');
  await dashboard.click();
  await match.filter({hasText:'匹配 7 条'}).waitFor();
  assert.equal(await rows.count(),7);
  await feed.getByText('接收请求内容超时').waitFor();
  const limits=feed.getByRole('button',{name:/流量限制/});
  const group=feed.getByRole('combobox',{name:'筛选请求类别'});
  await limits.press('Enter');
  await match.filter({hasText:'匹配 3 条'}).waitFor();
  assert.equal(await rows.count(),3);
  await group.selectOption('write');
  await match.filter({hasText:'匹配 2 条'}).waitFor();
  assert.equal(await rows.count(),2);
  await fit(320);
  await fit(390);
  await page.emulateMedia({colorScheme:'dark'});
  await snapshot('filter-mobile');
  await page.emulateMedia({colorScheme:'light'});
  await fit(768);
  await fit(1440);
  await snapshot('filter-desktop');
  const path='**/api/revive/defense?*';
  const poll=()=>page.evaluate(()=>window.tick5000());
  await group.focus();
  await page.route(path,async r=>{
    const response=await r.fetch();
    const data=await response.json();
    await r.fulfill({response,json:{...data,truncated:true}});
  },{times:1});
  await poll();
  await feed.getByText(/部分记录未保留/).waitFor();
  assert.equal(await limits.getAttribute('aria-pressed'),'true');
  assert.equal(await group.inputValue(),'write');
  assert.ok(await group.evaluate(el=>el===document.activeElement));
  await page.route(path,r=>r.fulfill({status:503,json:{error:'offline'}}),{times:1});
  await poll();
  await feed.getByText(/上次同步的记录/).waitFor();
  assert.equal(await rows.count(),2);
  await poll();
  await feed.getByText(/每 5 秒更新/).waitFor();
  assert.doesNotMatch(await feed.innerText(),/上次同步|部分记录未保留/);
  assert.equal(await group.inputValue(),'write');
  await page.getByRole('button',{name:'6 小时'}).click();
  await match.filter({hasText:'匹配 6 条'}).waitFor();
  assert.equal(await rows.count(),6);
  await feed.getByRole('button',{name:/响应拦截/}).click();
  assert.equal(await rows.count(),1);
  assert.match(await rows.first().innerText(),/HTTP 502/);
  // A late report from a different time range is not valid for this view.
  await page.route(path,async r=>{
    const response=await r.fetch();
    const data=await response.json();
    await r.fulfill({response,json:{...data,hours:24}});
  },{times:1});
  await poll();
  await feed.getByText(/上次同步的记录/).waitFor();
  await page.route(path,r=>r.fulfill({status:403,json:{}}),{times:1});
  await poll();
  await feed.getByText('无权读取防御记录').waitFor();
  assert.equal(await rows.count(),0);
  assert.equal(await feed.locator('.feed-metrics strong').first().textContent(),'');
  await poll();
  await feed.getByText('HTTP 502').waitFor();
  await page.getByRole('button',{name:'退出'}).click();
  await page.locator('form#login').waitFor();
  let requests=0;
  page.on('request',req=>{if(req.url().includes('/api/revive/defense?'))requests++});
  await page.getByRole('link',{name:'注册顾客账号'}).click();
  await page.fill('#register [name=name]','顾客甲');
  await page.fill('#register [name=password]',randomUUID());
  await page.click('#register button');
  await page.locator('.shell').waitFor();
  await page.evaluate(()=>location.hash='traffic');
  await page.waitForSelector('#app aside [href="#shop"][aria-current=page]');
  await poll();
  assert.equal(await page.locator('#defense-feed,#defense-overview').count(),0);
  assert.equal(requests,0);
});

test('跳转访问防护时连续加载失败，仍挂载的总览按时清除旧防护结果',async t=>{
  const page=await open(t,true);
  const card=page.locator('#defense-overview');
  await card.getByText('标准防护').waitFor();
  await page.route('**/api/revive/state?*',route=>route.fulfill({status:503,json:{error:'offline'}}));
  const fail=action=>Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/revive/state?hours=24')&&r.status()===503),
    action()
  ]);
  await fail(()=>card.click());
  assert.equal(new URL(page.url()).hash,'#traffic');
  await page.evaluate(()=>window.tick5000());
  await fail(()=>page.evaluate(()=>window.tick15000()));
  await page.evaluate(()=>window.expireOverview());
  assert.match(await card.innerText(),/数据待刷新/);
  assert.doesNotMatch(await card.innerText(),/标准防护|次拦截/);
});

test('无防御会话头：明确未接入，不展示虚构计数或发起防御查询',async t=>{
  const page=await open(t,false);
  const card=page.locator('#defense-overview');
  await card.getByText('未接入防御记录').waitFor();
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/defense?'))),false);
  await card.click();
  await page.getByText('此实例未接入防御记录').waitFor();
  assert.equal(await page.locator('.feed-controls').isVisible(),false);
  assert.equal(await page.locator('.feed-list').textContent(),'');
});
