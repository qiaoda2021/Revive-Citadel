'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const origin='https://example.invalid',owner='owner@example.invalid',wrong='other@example.invalid';
async function setup(){
 const db=new DatabaseSync(':memory:');
 for(const f of ['schema.sql','shop.sql'])db.exec(fs.readFileSync(path.join(__dirname,f),'utf8'));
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
  if(who){headers.set('oai-authenticated-user-id','fixture');headers.set('oai-authenticated-user-email',who)}
  const r=await app.fetch(new Request(origin+route,{headers,method:body?'POST':'GET',body}),env,{waitUntil:p=>pending.push(p)});
  await Promise.all(pending);return r
 }
 const decide=(data,h={})=>send('/api/owner/decision',owner,JSON.stringify(data),{origin,'content-type':'application/json','x-revive-action':'claim',...h});
 return {send,decide,db,env}
}
test('Fresh DB: masked directory only, no private data in HTML or public responses',async()=>{
 const {send,db,env}=await setup();
 a.ok(!(await (await send('/')).text()).includes('"id":"U1001"'));
 const {customers}=await (await send('/api/shop')).json();a.equal(customers.length,72);
 const orders=customers.flatMap(c=>c.orders);a.equal(orders.length,180);a.equal(orders.filter(o=>o.claim).length,30);
 for(const c of customers)a.deepEqual(Object.keys(c).sort(),['alias','city','id','joined','orders','tail','tier']);
 a.doesNotMatch(JSON.stringify(customers),/000-DEMO-|example.invalid|模拟会员|虚构街区|revision|stamp/);
 a.equal(db.prepare('select count(*) n from demo_orders').get().n,180);
 env.DB=null;a.equal((await send('/api/shop')).status,503);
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
 const state=async()=>(await (await send('/api/shop')).json()).customers[0].orders.find(o=>o.id===x.id).state;
 a.equal(await state(),'refunded');
 a.equal((await decide({...x,from:x.to,to:x.from,revision:1})).status,200);a.equal(await state(),'review');
 const m=await (await send('/api/monitor',owner)).json();a.equal(m.series.reduce((n,x)=>n+x.modified,0),2);
 db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON guard_events WHEN NEW.reason='orderChange' BEGIN SELECT RAISE(ABORT,'test'); END");
 a.equal((await decide({...x,revision:2})).status,503);a.equal(await state(),'review');
 a.equal((await (await send('/api/owner/orders',owner)).json()).history.length,2);
});
test('Isolated browser: cloud data, owner reveal/hide, change, refresh public view, monitoring and mobile',async()=>{
 const {send}=await setup();
 const b=await require('playwright').chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await b.newPage({viewport:{width:1380,height:960}});page.setDefaultTimeout(4000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
   const reply=await send(u.pathname+u.search,u.pathname.startsWith('/admin')||u.pathname.startsWith('/api/owner')||u.pathname.startsWith('/api/monitor')?owner:'',req.postData()||undefined,req.headers());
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
