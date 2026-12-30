'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const {mkdtemp,rm}=require('node:fs/promises');
const {once}=require('node:events');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

async function fixture(t){
  const {workspace}=await import('./server.mjs');
  const {protect}=await import('../../Revive_Defense/defend.mjs');
  const dir=await mkdtemp(join(tmpdir(),'revive-order-'));
  let browser,server,port=0;
  const errors=[],posts=[];
  async function stop(){
    if(!server?.listening)return;
    const closed=once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  t.after(async()=>{
    await browser?.close();
    await stop();
    await rm(dir,{recursive:true,force:true});
    assert.deepEqual(errors,[]);
  });
  async function start(){
    const app=workspace({filename:join(dir,'temporary.sqlite'),interval:0});
    protect(app);
    server=app.server;
    server.listen(port,'127.0.0.1');
    await once(server,'listening');
    port=server.address().port;
    return app.auth.setupKey;
  }
  const key=await start();
  const origin='http://127.0.0.1:'+port;
  browser=await chromium.launch({channel:'msedge'});
  const account=name=>({name,password:randomUUID()});
  async function write(context,path,data){
    const result=await context.request.post(origin+'/api/revive/'+path,{headers:{origin},data});
    assert.equal(result.status(),200,path);
  }
  async function read(context){
    const result=await context.request.get(origin+'/api/revive/shop');
    assert.equal(result.status(),200);
    return result.json();
  }
  const owner=await browser.newContext();
  await write(owner,'setup',{...account('文具店主'),key});
  await write(owner,'product',{name:'手工线装笔记本',cents:2590,stock:4,active:true});
  const buyer=account('样本顾客');
  async function customer(storageState){
    const context=await browser.newContext({storageState,viewport:{width:1440,height:900},colorScheme:'light'});
    if(!storageState)await write(context,'register',buyer);
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>{
      if(req.url()===origin+'/api/revive/order'&&req.method()==='POST')posts.push(req.postDataJSON());
    });
    await page.goto(origin+'/revive#shop');
    return page;
  }
  return {customer,buyer,posts,read,owner,write,account,restart:async()=>{await stop();await start()}};
}

const action=(page,name)=>page.locator('[data-a="'+name+'"]').first().click();
async function confirm(page){
  await action(page,'buy');
  await action(page,'confirm');
}
async function state(page,name){
  const card=page.locator('#order-recovery[data-state="'+name+'"]');
  await card.waitFor();
  return card;
}
async function layout(page,width,proof){
  await page.setViewportSize({width,height:width===1440?900:844});
  await page.mouse.move(0,0);
  await page.evaluate(()=>document.fonts.ready);
  assert.deepEqual(await page.evaluate(()=>[document.documentElement,document.querySelector('main'),
    document.querySelector('#order-recovery')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.tagName)),[]);
  if(proof&&process.env.REVIVE_ORDER_PROOF==='1')
    await page.screenshot({path:join(__dirname,'proof',proof+'.png'),animations:'disabled'});
}

test('Edge · 交易已提交但浏览器未收到答复，刷新和重启后只读核对原订单',async t=>{
  const lab=await fixture(t);
  const page=await lab.customer();
  await page.waitForSelector('[data-a=buy]');
  let status;
  await page.route('**/api/revive/shop',route=>route.abort('internetdisconnected'));
  await page.route('**/api/revive/order',async route=>{
    const result=await route.fetch({maxRetries:0});
    status=result.status();
    await route.abort('connectionreset');
  });
  await confirm(page);
  await state(page,'pending');
  assert.equal(status,200);
  assert.equal(await page.locator('[data-a=buy]:visible').count(),0);
  await page.reload();
  await state(page,'pending');
  await action(page,'checkOrder');
  await state(page,'pending');
  assert.equal(lab.posts.length,1);
  const [intent]=lab.posts;
  assert.equal(typeof intent.operationId,'string');
  const data=await lab.read(lab.owner);
  assert.equal(data.orders.length,1);
  assert.equal(data.products[0].stock,3);
  await lab.write(lab.owner,'product',{...data.products[0],cents:3200});
  // Restore only persistent browser state in a new context, not the JS heap.
  const saved=await page.context().storageState();
  assert.ok(!JSON.stringify(saved.origins).includes('笔记本'));
  await page.context().close();
  await lab.restart();
  const restored=await lab.customer(saved);
  const card=await state(restored,'found');
  assert.match(await card.innerText(),/已确认订单 #1/);
  assert.match(await card.innerText(),/¥25\.90/);
  assert.match(await card.innerText(),/已下单/);
  await layout(restored,1440,'order-recovered-desktop');
  await layout(restored,320);
  await layout(restored,390,'order-recovered-mobile');
  await card.locator('[data-a=orderDetail]').click();
  await restored.locator('dialog[open]').waitFor();
  await restored.locator('dialog [data-a=close]').click();
  await action(restored,'dismissOrder');
  await restored.reload();
  await restored.waitForSelector('[data-a=buy]');
  assert.equal(await restored.locator('#order-recovery').count(),0);
  assert.equal(lab.posts.length,1);
  const verified=await lab.read(restored.context());
  assert.equal(verified.orders[0].operationId,intent.operationId);
  assert.equal(verified.orders.length,1);
  assert.equal(verified.products[0].stock,3);
  await confirm(restored);
  await restored.locator('dialog').waitFor({state:'hidden'});
  await restored.getByText('已创建订单 #2',{exact:true}).waitFor();
  assert.equal(lab.posts.length,2);
  assert.notEqual(lab.posts[1].operationId,intent.operationId);
  assert.equal((await lab.read(lab.owner)).products[0].stock,2);
});

test('Edge · 请求未到达时不猜测同款旧单、不重发，停止核对须确认，切换账号不串单',async t=>{
  const lab=await fixture(t);
  const page=await lab.customer();
  await confirm(page);
  await page.getByText('已创建订单 #1',{exact:true}).waitFor();
  await page.route('**/api/revive/order',route=>route.abort('internetdisconnected'));
  await confirm(page);
  await state(page,'pending');
  await page.reload();
  await state(page,'pending');
  await layout(page,320);
  await layout(page,390,'order-pending-mobile');
  await action(page,'checkOrder');
  await state(page,'pending');
  assert.equal(await page.locator('[data-a=buy]:visible').count(),0);
  await action(page,'forgetOrder');
  await page.locator('dialog footer [data-a=close]').click();
  await state(page,'pending');
  assert.equal(lab.posts.length,2);
  await action(page,'forgetOrder');
  await action(page,'confirm');
  await page.waitForSelector('[data-a=buy]');
  assert.equal(lab.posts.length,2);
  await confirm(page);
  await state(page,'pending');
  await lab.write(page.context(),'register',lab.account('另一顾客'));
  await action(page,'checkOrder');
  // The compact header hides the account name, not the current account.
  await page.getByText(/顾客 · 另一顾客/).waitFor({state:'attached'});
  await page.waitForSelector('[data-a=buy]');
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('revive.order.'))),false);
  assert.equal(await page.locator('#order-recovery').count(),0);
  assert.deepEqual((await lab.read(page.context())).orders,[]);
  assert.equal(lab.posts.length,3);
  assert.equal((await lab.read(lab.owner)).orders.length,1);
});

test('Edge · 成交后网关回 502，会话失效时隐藏订单，重新登录本人后仍能核对',async t=>{
  const lab=await fixture(t);
  const page=await lab.customer();
  await page.waitForSelector('[data-a=buy]');
  await page.route('**/api/revive/order',async route=>{
    await route.fetch({maxRetries:0});
    await route.fulfill({status:502,json:{error:'暂时不可用'}});
  });
  await confirm(page);
  await state(page,'found');
  await page.context().clearCookies();
  await action(page,'refresh');
  await page.waitForSelector('#login');
  assert.equal(await page.locator('#order-recovery').count(),0);
  await page.fill('#login [name=name]',lab.buyer.name);
  await page.fill('#login [name=password]',lab.buyer.password);
  await page.click('#login button.main');
  const found=await state(page,'found');
  assert.match(await found.innerText(),/已确认订单 #1/);
  assert.equal(lab.posts.length,1);
  await action(page,'logout');
  await page.waitForSelector('#login');
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('revive.order.'))),false);
});

test('Edge · 禁止 307 重定向再次投递下单请求',async t=>{
  const lab=await fixture(t);
  const page=await lab.customer();
  await page.evaluate(()=>{AbortSignal.timeout=undefined});
  await page.route('**/api/revive/order',route=>route.fulfill({
    status:307,headers:{Location:'/api/revive/order'},body:''
  }),{times:1});
  await confirm(page);
  await state(page,'pending');
  assert.equal(lab.posts.length,1);
  assert.equal((await lab.read(lab.owner)).orders.length,0);
});

test('Edge · 切号时前一账号的迟到响应不渲染到新账号',async t=>{
  const lab=await fixture(t);
  const page=await lab.customer();
  await confirm(page);
  await page.getByText('已创建订单 #1',{exact:true}).waitFor();
  const old=await lab.read(page.context());
  await lab.write(page.context(),'register',lab.account('新顾客'));
  await page.route('**/api/revive/shop',route=>route.fulfill({json:old}),{times:1});
  await page.evaluate(()=>{location.hash='orders'});
  await page.getByText('暂时无法核对账号').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(),/样本顾客|手工线装笔记本/);
  await action(page,'refresh');
  await page.getByText(/顾客 · 新顾客/).waitFor();
  assert.equal(await page.locator('[data-a=orderDetail]').count(),0);
  assert.equal(lab.posts.length,1);
});

test('Edge · 不可保存标记不提交，明确拒绝不会留下待核对订单',async t=>{
  const lab=await fixture(t);
  const page=await lab.customer();
  await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw new Error('disabled')}});
  await confirm(page);
  await page.getByText(/无法保存订单核对信息/).waitFor();
  assert.equal(lab.posts.length,0);
  await page.reload();
  await page.waitForSelector('[data-a=buy]');
  const [p]=(await lab.read(lab.owner)).products;
  await lab.write(lab.owner,'product',{...p,cents:3000});
  await confirm(page);
  await page.getByText(/商品已变化/).waitFor();
  await page.reload();
  await page.waitForSelector('[data-a=buy]');
  assert.equal(await page.locator('#order-recovery').count(),0);
  assert.equal(lab.posts.length,1);
  assert.equal((await lab.read(lab.owner)).orders.length,0);
});
