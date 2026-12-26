const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');

test('控制台和浏览器关闭后仍执行防御，店主重新登录可看到期间的记录',async t=>{
  const {startLab}=await import('./lab.mjs');
  const {agent,store,close}=await startLab();
  let browser;
  t.after(async()=>{await browser?.close();await close()});
  const name='隔离验证店主',password=randomUUID();
  const errors=[];
  async function open(width){
    browser=await chromium.launch({channel:'msedge'});
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(8500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(agent.url+'/revive#traffic');
    return page;
  }
  async function signIn(page,mode){
    await page.fill('[name=name]',name);
    await page.fill('[name=password]',password);
    if(mode==='setup')await page.fill('[name=key]',store.setup);
    await page.click('#'+mode+' button');
    await page.locator('#defense-feed').getByText(/每 5 秒更新/).waitFor();
  }
  const first=await open(1440);
  await signIn(first,'setup');
  await first.getByText(/暂无防御拦截/).waitFor();
  await first.getByRole('button',{name:'退出'}).click();
  await first.waitForSelector('#login');
  await browser.close();
  const before=Date.now();
  // A single out-of-range filter in this disposable shop. No fabricated
  // telemetry, production calls, real customer records or session reuse.
  const check=await fetch(agent.url+'/api/revive/state?hours=12');
  assert.equal(check.status,400);
  await check.text();
  const snap=await agent.command('status');
  assert.equal(snap.totals.blocked,1);
  assert.ok((await agent.command('audit'))[0].at>=before);
  const mobile=await open(360);
  assert.equal(await mobile.locator('#defense-feed').count(),0);
  await signIn(mobile,'login');
  const panel=mobile.locator('#defense-feed');
  await panel.getByText('HTTP 400').waitFor();
  assert.equal(await panel.locator('.feed-metrics strong').first().textContent(),'1');
  assert.equal(await panel.locator('[data-event]').count(),1);
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal((await fetch(agent.url+'/api/revive/state?hours=12')).status,400);
  await mobile.waitForFunction(()=>document.querySelectorAll('#defense-feed [data-event]').length===2);
  assert.equal(await panel.locator('.feed-metrics strong').first().textContent(),'2');
  assert.equal((await agent.command('status')).totals.blocked,2);
  assert.deepEqual(errors,[]);
});
