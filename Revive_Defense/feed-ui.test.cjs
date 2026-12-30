const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const {join}=require('node:path');

test('Edge 实时拦截 · 自动同步、断线恢复、时段切换、手机布局和退出',async t=>{
  const {workspace}=await import('../Citadel_Workbench/live/server.mjs');
  const {protect}=await import('./defend.mjs');
  const app=workspace({interval:0,ai:{}});
  protect(app);
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(()=>app.server.close());
  const base='http://127.0.0.1:'+app.server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:1440,height:930}});
  p.setDefaultTimeout(9500);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'/revive');
  await p.fill('[name=key]',app.auth.setupKey);
  await p.fill('[name=name]','验证店主');
  await p.fill('[name=password]',randomUUID());
  await p.click('#setup button');
  await p.getByRole('link',{name:'实时拦截'}).click();
  const feed=p.locator('#defense-feed');
  await feed.getByText(/暂无防御拦截/).waitFor();
  const live=feed.locator('.gateway-pulse strong');
  assert.ok(Number(await live.first().textContent())>0);
  assert.deepEqual((await live.allTextContents()).slice(1),['0','0']);
  // Ordinary invalid time range on the private loopback test instance only.
  assert.equal((await fetch(base+'/api/revive/state?hours=12')).status,400);
  await feed.getByText('请求参数或格式无效').waitFor();
  assert.equal(await feed.locator('.feed-metrics strong').first().textContent(),'1');
  assert.deepEqual((await live.allTextContents()).slice(1),['1','0']);
  const path='**/api/revive/defense?*';
  await p.route(path,r=>r.fulfill({status:503,json:{error:'offline'}}),{times:1});
  await feed.getByText(/同步中断/).waitFor();
  assert.equal(await live.count(),0);
  await feed.getByText('请求参数或格式无效').waitFor();
  await feed.getByText(/每 5 秒更新/).waitFor();
  assert.equal(await live.count(),3);
  await p.route('**/api/revive/state?hours=6',r=>r.fulfill({status:503,json:{error:'测试时段不可用'}}),{times:1});
  await p.getByRole('button',{name:'6 小时'}).click();
  await p.getByText('测试时段不可用').waitFor();
  assert.equal(await p.locator('.chart g').count(),24);
  const next=await p.waitForResponse(r=>r.url().includes('/api/revive/defense?hours='));
  assert.ok(next.url().endsWith('hours=24'));
  await p.getByRole('button',{name:'6 小时'}).click();
  await p.waitForFunction(()=>document.querySelectorAll('.chart g').length===6);
  await feed.getByText('HTTP 400').waitFor();
  assert.equal(await p.locator('.chart g').count(),6);
  for(const width of [1440,768,390,320]){
    await p.setViewportSize({width,height:880});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      document.querySelector('.feed-list').scrollWidth<=document.querySelector('.feed-list').clientWidth));
    if(process.env.REVIVE_TEST_SHOTS)await p.screenshot({path:join(process.env.REVIVE_TEST_SHOTS,'feed-'+width+'.png')});
  }
  await p.route('**/api/revive/session',r=>r.abort(),{times:1});
  await p.getByRole('button',{name:'退出'}).click();
  await p.getByText('连接失败').waitFor();
  assert.equal(await feed.count(),0);
  await p.getByRole('button',{name:'重新连接'}).click();
  await p.waitForSelector('form#login');
  assert.equal(await feed.count(),0);
  assert.deepEqual(errors,[]);
});
