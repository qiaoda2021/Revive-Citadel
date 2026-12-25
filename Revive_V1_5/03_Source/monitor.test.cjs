'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),test=require('node:test');
const {DatabaseSync}=require('node:sqlite');
const out=path.join(__dirname,'../04_Verification');
const sql=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
const owner='test-owner@example.invalid';
function store(db){
 function prepare(q){
  const p=db.prepare(q);let values=[];
  return {bind(...input){values=input;return this},first(){return p.get(...values)},run(){p.run(...values);return {success:true}},all(){return {success:true,results:p.all(...values)}}}
 }
 return {prepare,async batch(stmts){return stmts.map(s=>s.all())}};
}
async function setup(){
 const db=new DatabaseSync(':memory:');db.exec(sql+fs.readFileSync(path.join(__dirname,'shop.sql'),'utf8')+fs.readFileSync(path.join(__dirname,'products.sql'),'utf8'));
 const app=(await import('../01_Prototype/worker.mjs?instance='+Math.random())).default;
 const env={REVIVE_OWNER_EMAIL:owner,DB:store(db)};
 async function send(route='/',who='',method='GET'){
  const pending=[];
  const headers=new Headers();
  if(who){headers.set('oai-authenticated-user-id','fixture-user');headers.set('oai-authenticated-user-email',who)}
  const req=new Request('https://example.invalid'+route,{method,headers});
  const res=await app.fetch(req,env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return res
 }
 return {env,db,send}
}
test('Hosted identity boundaries apply independently to page, data and full export',async()=>{
 const {env,send}=await setup();
 const page=await (await send('/admin')).text();
 assert.match(page,/signin-with-chatgpt/);assert.ok(!page.includes(owner)&&!page.includes('请求时间线'));
 for(const route of ['/api/monitor','/api/monitor/export']){
  assert.equal((await send(route)).status,401);
  assert.equal((await send(route,'other@example.invalid')).status,403);
  assert.equal((await send(route,owner,'POST')).status,405);
  const ok=await send(route,owner);assert.equal(ok.status,200);assert.match(ok.headers.get('Cache-Control'),/no-store/);
  assert.ok(!(await ok.text()).includes(owner))
 }
 assert.equal((await send('/admin','other@example.invalid')).status,403);
 assert.match(await (await send('/admin',owner)).text(),/请求时间线/);
 assert.equal((await send('/api/monitor?minutes=18',owner)).status,400);
 env.REVIVE_OWNER_EMAIL=undefined;assert.equal((await send('/api/monitor',owner)).status,403);
});
test('Real SQL decisions, redaction, range, alerts, separate export and monitoring polls',async()=>{
 const {db,send}=await setup();await send('/');await send('/not-a-route?private=DO_NOT_LOG');await send('/admin','other@example.invalid');await send('/','', 'POST');
 const first=await (await send('/api/monitor',owner)).json();
 assert.equal(first.events.length,4);assert.ok(!JSON.stringify(first).includes('DO_NOT_LOG'));
 assert.deepEqual(first.events.map(e=>e.status),[405,403,404,200]);
 assert.equal(first.series.reduce((n,e)=>n+e.protectedDenials,0),1);
 assert.equal((await (await send('/api/monitor?alerts=1',owner)).json()).events.length,1);
 const reply=await send('/api/monitor/export',owner);assert.match(reply.headers.get('content-disposition'),/attachment/);
 assert.equal((await reply.json()).events.length,4);
 assert.equal((await (await send('/api/monitor',owner)).json()).events[0].resource,'export');
 db.exec('UPDATE guard_events SET at=0');await send('/');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM guard_events').get().n,1);
 db.exec("INSERT INTO guard_events(id,at,method,resource,status,decision,reason,priority,wait) VALUES(10025,9999999999999,'GET','home',200,'allow','ok',0,0)");
 await send('/');assert.equal(db.prepare('SELECT MIN(id) AS n FROM guard_events').get().n,10025);
});
test('Unavailable database does not expose monitoring data or take down public demo',async()=>{
 const {env,send}=await setup();env.DB=undefined;
 assert.equal((await send('/api/monitor',owner)).status,503);assert.equal((await send('/')).status,200)
});
test('Isolated browser fixture: authenticated live timeline, filtering, download and expiry',async()=>{
 const {chromium}=require('playwright');const {send,db}=await setup();
 await send('/');await send('/admin','other@example.invalid');await send('/unknown');
 db.prepare("INSERT INTO guard_events(at,method,resource,status,decision,reason,priority,wait) VALUES(?,?,?,?,?,?,?,?)").run(Date.now(),'GET','home',429,'limit','volume',1,30);
 const b=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await b.newPage({viewport:{width:1400,height:1050},acceptDownloads:true});p.setDefaultTimeout(5000);
  let identity=owner;const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://example.invalid'){await route.abort();return}
    const r=await send(url.pathname+url.search,identity);
    await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers.entries()),body:await r.text()})
  });
  await p.goto('https://example.invalid/admin');await p.waitForSelector('#data:visible');
  assert.equal(await p.innerText('#alerts'),'2');assert.equal(await p.innerText('#limited'),'1');
  assert.equal(await p.locator('tbody tr').count(),5);
  await p.screenshot({path:path.join(out,'admin-fixture.png'),fullPage:true});
  await p.check('#only');await p.waitForFunction(()=>document.querySelectorAll('tbody tr').length===2);
  const dl=p.waitForEvent('download');await p.click('#download');const f=await dl;
  assert.equal(JSON.parse(fs.readFileSync(await f.path(),'utf8')).events.length,5);
  await p.selectOption('#range','1440');await p.waitForFunction(()=>document.getElementById('range').disabled===false);
  await p.setViewportSize({width:390,height:840});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.screenshot({path:path.join(out,'mobile-fixture.png'),fullPage:true});
  identity='';await p.click('#refresh');await p.waitForSelector('[href*="signin-with-chatgpt"]');assert.equal(await p.locator('#rows').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await b.close()}
});
