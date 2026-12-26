import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {workspace} from './server.mjs';

const account=name=>({name,password:'Temporary-test-password-73'});
const item={name:'蓝色帆布包',cents:32900,stock:1,active:true};
async function boot(t,filename) {
  const {server,auth}=workspace({filename,interval:0});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  async function stop(){
    if(!server.listening)return;
    server.close();
    await once(server,'close');
  }
  t.after(stop);
  function client(){
    let cookie='';
    async function request(path,data,extra={}){
      const res=await fetch(origin+'/api/revive/'+path,{
        headers:{origin,cookie,'Content-Type':'application/json',...extra},
        method:data===undefined?'GET':'POST',body:JSON.stringify(data)
      });
      const session=res.headers.get('set-cookie');
      if(session){
        assert.match(session,/HttpOnly/i);
        assert.match(session,/SameSite=Strict/i);
        cookie=session.split(';')[0];
      }
      return {status:res.status,body:await res.json()};
    }
    const call=async(path,data,expected=200,extra)=>{
      const {status,body}=await request(path,data,extra);
      assert.equal(status,expected,path+' '+(body.error||status));
      return body;
    };
    return Object.assign(call,{request});
  }
  const owner=client();
  if(auth.setupKey) await owner('setup',{...account('店主'),key:auth.setupKey});
  else await owner('login',account('店主'));
  return {owner,client,stop};
}

test('店主只能初始化一次，身份来自会话，未登录和跨站写入均不生效',async t=>{
  const {owner,client}=await boot(t);
  const guest=client();
  assert.equal((await guest('session')).setup,false);
  await guest('setup',{...account('新店主'),key:'unused'},403);
  await guest('report',undefined,401);
  await owner('product',item,403,{origin:'https://other.example'});
  const {user}=await guest('register',{...account('顾客甲'),role:'owner'});
  assert.equal(user.role,'member');
  assert.deepEqual((await guest('shop')).products,[]);
  await guest('product',{...item,role:'owner'},403);
  await guest('report',undefined,403);
  await guest('state',undefined,403);
  await guest('policy',{name:'priceGuard',action:'test',version:1},403);
  await guest('logout',{});
  assert.equal((await guest('session')).user,null);
  await guest('favorite',{id:1,saved:true},401);
});

test('并发购买最后一件只成功一次；顾客看不到他人订单，重复处理退货不重复入库',async t=>{
  const {owner,client}=await boot(t);
  await owner('product',item);
  const a=client(),b=client();
  await a('register',account('顾客甲'));
  await b('register',account('顾客乙'));
  const [p]=(await a('shop')).products;
  const req={id:p.id,version:p.version,cents:1};
  const results=await Promise.all([a.request('order',req),b.request('order',req)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const [buyer,other]=results[0].status===200?[a,b]:[b,a];
  await buyer('favorite',{id:p.id,saved:true});
  const data=await buyer('shop'), peer=await other('shop');
  assert.equal(data.products[0].stock,0);
  assert.equal(data.orders.length,1);
  assert.equal(data.orders[0].cents,item.cents);
  assert.deepEqual(data.favorites,[p.id]);
  assert.deepEqual(peer.orders,[]);
  assert.deepEqual(peer.customers,[]);
  assert.deepEqual(peer.favorites,[]);
  const id=data.orders[0].id;
  await other('return',{id,reason:'退单'},409);
  await buyer('return',{id,reason:'尺寸偏小'});
  await buyer('decision',{id,accept:true},403);
  await owner('decision',{id,accept:true});
  await owner('decision',{id,accept:true},409);
  const after=await owner('shop');
  assert.equal(after.orders.length,1);
  assert.equal(after.orders[0].status,'returned');
  assert.equal(after.products[0].stock,1);
  const traffic=await owner('state?hours=6');
  assert.equal(traffic.trend.length,6);
  assert.ok(traffic.traffic.some(r=>r.endpoint==='decision'&&r.status===403));
});

test('验证和发布分离，旧审批失效，已启用规则可依次撤回，业务数据保留',async t=>{
  const {owner}=await boot(t);
  await owner('product',item);
  const policy=(name,action,version,status)=>owner('policy',{name,action,version},status);
  const price='priceGuard',limit='orderLimit';
  const start=await owner('state');
  const v=start.version;
  await policy(price,'apply',v,409);
  const checked=await policy(price,'test',v);
  assert.ok(checked.checks.length>=8 && checked.checks.every(c=>c.ok));
  assert.equal((await owner('state')).active[price],false);
  await policy(limit,'test',v);
  await policy(price,'apply',v);
  await policy(limit,'apply',v,409);
  await policy(limit,'apply',v+1,409);
  const [product]=(await owner('shop')).products;
  const sale={...product,cents:500};
  await owner('product',sale,409);
  await policy(limit,'test',v+1);
  await policy(limit,'apply',v+1);
  assert.equal((await owner('state')).undo,limit);
  await policy(price,'undo',v+2,409);
  await policy(limit,'undo',v+2);
  assert.equal((await owner('state')).undo,price);
  await owner('product',sale,409);
  await policy(price,'undo',v+3);
  await owner('product',sale);
  const current=await owner('state');
  assert.deepEqual(current.active,start.active);
  assert.equal(current.version,v+4);
  assert.equal(current.undo,null);
  assert.equal(current.lastRun.version,current.version);
  const shop=await owner('shop');
  assert.equal(shop.products.length,1);
  assert.equal(shop.products[0].cents,500);
  assert.equal(shop.orders.length,0);
});

test('发布过程出现异常，事务恢复原生效配置，必须重新验证才能批准',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'revive-fault-test-'));
  const file=join(dir,'test.sqlite');
  let app;
  try {
    app=await boot(t,file);
    const {owner}=app;
    const request={version:1,name:'priceGuard'};
    await owner('policy',{...request,action:'test'});
    // Simulate a storage failure inside this temporary database only.
    const db=new DatabaseSync(file);
    try {
      db.exec("CREATE TRIGGER fail_write BEFORE INSERT ON versions BEGIN SELECT RAISE(ABORT,'test failure'); END");
      await owner('policy',{...request,action:'apply'});
      db.exec('DROP TRIGGER fail_write');
    } finally { db.close(); }
    const rolled=await owner('state');
    assert.equal(rolled.version,1);
    assert.equal(rolled.active.priceGuard,false);
    assert.ok(rolled.activity.some(r=>r.kind==='自动回滚'));
    await owner('policy',{...request,action:'apply'},409);
    await owner('policy',{...request,action:'test'});
    await owner('policy',{...request,action:'apply'});
    assert.equal((await owner('state')).active.priceGuard,true);
  } finally {
    await app?.stop();
    await rm(dir,{recursive:true,force:true});
  }
});

test('本地检查不保存原文，账目、规则、操作记录和检查结果跨重启保留',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'revive-api-test-'));
  const file=join(dir,'test.sqlite');
  let app;
  try {
    app=await boot(t,file);
    const {owner,client}=app;
    await owner('product',item);
    const buyer=client();
    await buyer('register',account('顾客甲'));
    await buyer('order',{id:1,version:1});
    const text='private-canary@company.example';
    const result=await owner('check',{kind:'content',text});
    assert.ok(!result.redacted.includes(text));
    await owner('check',{kind:'content',text,ai:true},400);
    await owner('policy',{action:'test',version:1,name:'returnGuard'});
    await owner('policy',{action:'apply',version:1,name:'returnGuard'});
    await buyer('return',{id:1,reason:text},422);
    await app.stop();
    app=await boot(t,file);
    const report=await app.owner('report');
    assert.equal(report.count,1);
    assert.equal(report.inspections[0].level,result.level);
    assert.ok(!JSON.stringify(report).includes(text));
    assert.ok(!JSON.stringify(report).includes(account('店主').password));
    assert.equal(report.active.returnGuard,true);
    assert.ok(report.activity.some(r=>r.kind==='批准规则'));
    assert.equal((await app.owner('shop')).orders[0].status,'placed');
  } finally {
    await app?.stop();
    await rm(dir,{recursive:true,force:true});
  }
});
