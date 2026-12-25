'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const origin='https://example.invalid',owner='owner@example.invalid',wrong='other@example.invalid';
async function setup(){
 const db=new DatabaseSync(':memory:');
 for(const f of ['schema.sql','shop.sql','products.sql'])db.exec(fs.readFileSync(path.join(__dirname,f),'utf8'));
 const DB={
  prepare(q){
   const s=db.prepare(q);let v=[];
   return {bind(...x){v=x;return this},first(){return s.get(...v)},all(){return {success:true,results:s.all(...v)}},run(){s.run(...v);return {success:true}}};
  },
  async batch(statements){
   db.exec('BEGIN');try{const rows=statements.map(s=>s.all());db.exec('COMMIT');return rows}catch(e){db.exec('ROLLBACK');throw e}
  }
 };
 const app=(await import('../01_Prototype/worker.mjs?shop='+Math.random())).default;
 const env={DB,REVIVE_OWNER_EMAIL:owner};
 async function send(route,who='',body,headers0={}){
  const pending=[],headers=new Headers(headers0);
  if(who){headers.set('oai-authenticated-user-id','fixture-'+who.split('@')[0]);headers.set('oai-authenticated-user-email',who)}
  const r=await app.fetch(new Request(origin+route,{headers,method:body?'POST':'GET',body}),env,{waitUntil:p=>pending.push(p)});
  await Promise.all(pending);return r
 }
 const decide=(data,h={})=>send('/api/owner/decision',owner,JSON.stringify(data),{origin,'content-type':'application/json','x-revive-action':'claim',...h});
 return {send,decide,db,env}
}
test('Fresh DB: owner-only masked directory, no private data in HTML or masked responses',async()=>{
 const {send,db,env}=await setup();
 a.ok(!(await (await send('/')).text()).includes('"id":"U1001"'));
 const {customers}=await (await send('/api/shop',owner)).json();a.equal(customers.length,72);
 const orders=customers.flatMap(c=>c.orders);a.equal(orders.length,180);a.equal(orders.filter(o=>o.claim).length,30);
 for(const c of customers)a.deepEqual(Object.keys(c).sort(),['alias','city','id','joined','orders','tail','tier']);
 a.doesNotMatch(JSON.stringify(customers),/000-DEMO-|example.invalid|模拟会员|虚构街区|revision|stamp/);
 a.equal(db.prepare('select count(*) n from demo_orders').get().n,180);
 env.DB=null;a.equal((await send('/api/shop',owner)).status,503);
});
test('Per-route authorization and audited single-record access',async()=>{
 const {send,env}=await setup();
 a.match(await (await send('/admin/orders')).text(),/return_to=%2Fadmin%2Forders/);
 for(const path of ['/api/owner/orders','/api/owner/profile?id=U1001','/api/owner/decision']){
  a.equal((await send(path)).status,401);a.equal((await send(path,wrong)).status,403);
 }
 const orders=await (await send('/api/owner/orders',owner)).json();
 a.equal(orders.orders.length,180);a.doesNotMatch(JSON.stringify(orders),/000-DEMO-|example.invalid|模拟会员|虚构街区/);
 const detail=await send('/api/owner/profile?id=U1001',owner);a.match(detail.headers.get('cache-control'),/no-store/);
 const profile=await detail.json();a.match(profile.phone,/^000-DEMO-/);a.match(profile.email,/@example.invalid$/);
 const m=await (await send('/api/monitor',owner)).json();
 a.equal(m.series.reduce((n,x)=>n+x.bizDenied,0),6);a.equal(m.series.reduce((n,x)=>n+x.profiles,0),1);
 a.ok(!JSON.stringify(m).includes(profile.phone));env.REVIVE_OWNER_EMAIL='';a.equal((await send('/api/owner/orders',owner)).status,403);
});
test('Order transitions, synchronized projection, concurrency, reversible state and atomic audit',async()=>{
 const {send,decide,db}=await setup();
 const x={id:'R601001',from:'review',to:'refunded',revision:0};
 a.equal((await decide(x,{origin:'https://other.invalid'})).status,403);
 a.equal((await decide({...x,extra:'bad'})).status,400);
 a.equal((await decide({...x,to:'paid'})).status,400);
 a.equal((await decide({...x,extra:'x'.repeat(520)})).status,400);
 a.equal((await decide(x)).status,200);a.equal((await decide(x)).status,409);
 const state=async()=>(await (await send('/api/shop',owner)).json()).customers[0].orders.find(o=>o.id===x.id).state;
 a.equal(await state(),'refunded');
 a.equal((await decide({...x,from:x.to,to:x.from,revision:1})).status,200);a.equal(await state(),'review');
 const m=await (await send('/api/monitor',owner)).json();a.equal(m.series.reduce((n,x)=>n+x.modified,0),2);
 db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON guard_events WHEN NEW.reason='orderChange' BEGIN SELECT RAISE(ABORT,'test'); END");
 a.equal((await decide({...x,revision:2})).status,503);a.equal(await state(),'review');
 a.equal((await (await send('/api/owner/orders',owner)).json()).history.length,2);
});
test('Isolated browser: cloud data, owner reveal/hide, change, refresh admin directory, monitoring and mobile',async()=>{
 const {send}=await setup();
 const b=await require('playwright').chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await b.newPage({viewport:{width:1380,height:960}});page.setDefaultTimeout(4000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
   const reply=await send(u.pathname+u.search,u.pathname==='/api/shop'||u.pathname.startsWith('/admin')||u.pathname.startsWith('/api/owner')||u.pathname.startsWith('/api/monitor')?owner:'',req.postData()||undefined,req.headers());
   await route.fulfill({status:reply.status,headers:Object.fromEntries(reply.headers),body:await reply.text()})
  });
  const shot=n=>page.screenshot({path:path.join(__dirname,'../04_Verification/'+n+'.png')});
  await page.goto(origin+'/#customers');await page.waitForSelector('.cx-profile');
  await page.click('[data-act=cust-reload]');await page.waitForSelector('.cx-profile');await shot('cloud-customers');
  await page.goto(origin+'/admin/orders');await page.waitForSelector('#records button');
  a.equal(await page.locator('#records button').count(),180);
  await page.fill('#search','R601001');await page.getByText('查看受限资料',{exact:false}).click();await page.waitForSelector('.private');
  await page.getByText('隐藏资料 · 30 秒后自动隐藏').click();a.equal(await page.locator('.private').count(),0);
  await page.getByText('驳回申请').click();await page.waitForSelector('#issue:has-text("已更新")');await page.fill('#search','');await shot('owner-orders');
  await page.setViewportSize({width:390,height:840});a.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot('owner-mobile');
  await page.goto(origin+'/#customers');await page.waitForSelector('.cx-profile:has-text("已驳回")');
  await page.goto(origin+'/admin');await page.waitForSelector('#privacy:has-text("售后变更 1 次")');
  a.deepEqual(errors,[]);
 }finally{await b.close()}
});
test('Dual sign-in: customer data, orders, monitoring and inventory independently require owner',async()=>{
 const {send}=await setup();
 for(const p of ['/admin','/admin/orders','/admin/customers','/admin/products']){
  const r=await send(p);a.ok((await r.text()).includes('return_to='+encodeURIComponent(p)));
  a.equal((await send(p,wrong)).status,403);a.equal((await send(p,owner)).status,200)
 }
 for(const p of ['/api/shop','/api/owner/products','/api/owner/product','/api/owner/orders','/api/monitor']){
  a.equal((await send(p)).status,401);a.equal((await send(p,wrong)).status,403)
 }
 a.match(await (await send('/user')).text(),/用户登录/);
 a.equal((await send('/api/products')).status,401);
 a.equal((await send('/api/favorites')).status,401);
 a.equal((await send('/user',wrong)).status,200);
});
test('Inventory: all 12 historic products, add/edit and stale revision, no retrospective order updates',async()=>{
 const {send,db}=await setup();await send('/');
 const items=async who=>(await (await send(who===owner?'/api/owner/products':'/api/products',who)).json()).items;
 const initial=await items(owner);a.equal(initial.length,12);a.equal(db.prepare('SELECT count(DISTINCT product) n FROM demo_orders').get().n,12);
 a.equal(db.prepare('SELECT count(*) n FROM demo_orders o JOIN demo_products p ON p.title=o.product AND p.cents=o.amount*100').get().n,180);
 const write=data=>send('/api/owner/product',owner,JSON.stringify(data),{origin,'content-type':'application/json','x-revive-action':'product'});
 const {sku,title,category,revision}=initial[0],change={sku,title,category,revision,cents:12550,stock:0,active:1};
 a.equal((await write({...change,stock:-1})).status,400);a.equal((await write(change)).status,200);a.equal((await write(change)).status,409);
 const visible=(await items(wrong))[0];a.equal(visible.available,0);a.equal(visible.cents,12550);a.equal(visible.stock,undefined);
 a.equal((await write({...change,revision:1,active:0})).status,200);a.equal((await items(wrong)).length,11);
 a.equal((await write({...change,sku:'',title:'模拟新商品'})).status,200);a.equal((await items(owner)).length,13);
 a.equal(db.prepare("select count(*) n from guard_events where reason='productChange'").get().n,3);
 a.equal(db.prepare("select amount from demo_orders where id='R601001'").get().amount,329);
});
test('Member favorites are isolated and idempotent',async()=>{
 const {send}=await setup();
 const save=(who,saved)=>send('/api/favorites',who,JSON.stringify({sku:'RV001',saved}),{origin,'content-type':'application/json','x-revive-action':'favorite'});
 const seen=async who=>(await (await send('/api/products',who)).json()).items[0].saved;
 a.equal((await save(wrong,true)).status,200);await save(wrong,true);
 a.equal(await seen(wrong),1);a.equal(await seen(owner),0);await save(wrong,false);a.equal(await seen(wrong),0)
});
test('Browser: login chooser, role-specific navigation, favorites and stock edits at desktop/mobile',async()=>{
 const {send}=await setup(),b=await require('playwright').chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await b.newPage({viewport:{width:1400,height:940}});let who='';const errors=[];p.setDefaultTimeout(5500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
   const res=await send(u.pathname+u.search,who,req.postData()||undefined,req.headers());
   await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()})
  });
  const shot=name=>p.screenshot({path:path.join(__dirname,'../04_Verification/'+name+'.png')});
  const width=async n=>{await p.setViewportSize({width:n,height:940});a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'width '+n+':'+p.url())};
  await p.goto(origin);await p.click('.login-open');a.equal(await p.locator('.role-choice').count(),2);
  for(const r of ['user','admin'])a.equal(await p.locator('a[href="/signin-with-chatgpt?return_to=%2F'+r+'"][target="_top"]').count(),1);
  await shot('login');await width(360);await shot('login-mobile');
  who=wrong;await p.goto(origin+'/');await p.click('.login-open');await p.click('.role-choice[href="/user"]');
  await p.waitForSelector('.item');a.equal(await p.locator('.item').count(),12);a.equal(await p.locator('a[href="/admin"]').count(),0);
  await p.locator('.item button').first().click();await p.waitForSelector('.fav');await p.reload();await p.waitForSelector('.fav');await width(390);await shot('member');
  await p.selectOption('#filter','saved');a.equal(await p.locator('.item').count(),1);
  who=owner;await width(1400);await p.goto(origin+'/');await p.click('.rv-short');await p.waitForSelector('#data:visible');
  await p.click('a[href="/admin/customers"]');await p.waitForSelector('.cx-profile');await shot('admin-customers');
  await p.click('a[href="/admin/orders"]');await p.waitForSelector('#records button');await p.click('a[href="/admin/products"]');await p.waitForSelector('.item');await shot('admin-products');
  await p.locator('.item button').first().click();await p.fill('#price','15.50');await p.fill('#stock','99');await p.click('#save');
  await p.waitForSelector('.item:has-text("¥15.50")');await width(360);await shot('admin-mobile');
  await p.click('#new');await p.fill('#title','新品');await p.fill('#price','11');await p.click('#save');await p.waitForSelector('.item:has-text("新品")');
  a.equal(await p.locator('.item').count(),13);await p.click('a[href="/user"]');await p.waitForSelector('.item:has-text("¥15.50")');a.equal(await p.locator('.item').count(),12);
  a.deepEqual(errors,[])
 }finally{await b.close()}
});
