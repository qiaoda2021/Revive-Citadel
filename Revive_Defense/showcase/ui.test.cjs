const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {once}=require('node:events');
const {join}=require('node:path');
const {mkdirSync}=require('node:fs');
test('独立浏览器同时连接、验证规则、交易、恢复、重置和窄屏显示',async t=>{
  const {guestServer}=await import('./server.mjs');
  // Bind the random loopback port before creating the request handler.
  const http=require('node:http');
  const local=http.createServer();
  local.listen(0,'127.0.0.1');
  await once(local,'listening');
  const origin='http://127.0.0.1:'+local.address().port;
  const demo=guestServer({origin});
  local.on('request',demo.server.listeners('request')[0]);
  t.after(async()=>{local.close();await demo.close()});
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const errors=[];
  const shot=async(page,name)=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.DEMO_SHOTS){
      mkdirSync(process.env.DEMO_SHOTS,{recursive:true});
      await page.screenshot({path:join(process.env.DEMO_SHOTS,name+'.png'),fullPage:true});
    }
  };
  const open=async width=>{
    const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<600,isMobile:width<600});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.name));
    await page.goto(origin+'/revive/demo/');
    await shot(page,'start-'+width);
    return page;
  };
  const step=async(page,op)=>{
    const button=page.locator('#next[data-action="'+op+'"]:enabled');
    if(page.viewportSize().width<600)await button.tap();
    else await button.click();
  };
  const [a,b,c]=await Promise.all([open(1440),open(390),open(320)]);
  for(const page of [a,b]){
    for(const op of ['add','verify','install','check','observe'])await step(page,op);
    await page.waitForSelector('[data-action=approve]:enabled');
    await shot(page,'rules-'+page.viewportSize().width);
    for(const op of ['approve','activate'])await step(page,op);
    await page.waitForSelector('[data-action=trial]:enabled');
  }
  await step(b,'trial');
  await b.getByText('已退货').waitFor();
  await b.reload();
  await b.getByText('已退货').waitFor();
  await shot(b,'result-390');
  await a.reload();
  await a.waitForSelector('[data-action=trial]:enabled');
  assert.equal(await a.getByText('已退货').count(),0);
  await b.click('#end');await b.click('button[value=end]');
  await b.waitForSelector('[data-action=add]:enabled');
  await a.click('#extra');await a.getByText('2 次').waitFor();
  await c.waitForSelector('[data-action=add]:enabled');
  assert.deepEqual(errors,[]);
});
