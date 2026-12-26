import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {workspace} from '../Citadel_Workbench/live/server.mjs';
import {protect} from './defend.mjs';

// Real workspace, synthetic accounts, no persistent DB, network model or production calls.
test('动态工作台联调 · 店主、顾客和访客的合法响应均能通过，防御日志不含业务字段',async t=>{
  const app=workspace({filename:':memory:',ai:{},interval:0});
  const defense=protect(app);
  const server=app.server;
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  const base='http://127.0.0.1:'+server.address().port;
  const privateValues=[app.auth.setupKey];
  function client(){
    let cookie='';
    return async (action,data)=>{
      const headers={};
      if(cookie)headers.Cookie=cookie;
      const opt={headers,redirect:'error'};
      if(data){
        headers.Origin=base; headers['Content-Type']='application/json';
        opt.method='POST';opt.body=JSON.stringify(data);
      }
      const res=await fetch(base+'/api/revive/'+action,opt);
      assert.equal(res.status,200,action);
      if(res.headers.has('set-cookie')){
        cookie=res.headers.get('set-cookie').split(';')[0];
        privateValues.push(cookie);
      }
      return res.json();
    };
  }
  const admin=client(),buyer=client(),other=client(),guest=client();
  for(const path of ['/revive','/revive/','/revive.html','/revive/app.js','/revive/app.css']){
    const res=await fetch(base+path,{redirect:'error'});
    assert.equal(res.status,200);
    await res.arrayBuffer();
  }
  assert.equal((await guest('session')).setup,true);
  const userName='𠀀'.repeat(18);
  privateValues.push(userName,'练习店主','另一个顾客','测试围巾');
  await admin('setup',{name:'练习店主',password:randomUUID(),key:app.auth.setupKey});
  const key='sk-'+randomUUID();
  privateValues.push(key);
  const config=await admin('ai-settings');
  assert.equal(config.configured,false);
  await admin('ai-settings',{action:'save',key,model:config.model,enabled:false,revision:config.revision});
  assert.equal((await admin('ai-settings')).configured,true);
  await admin('ai-settings',{action:'remove',revision:1});
  await admin('product',{name:'测试围巾',cents:15900,stock:3,active:true});
  await buyer('register',{name:userName,password:randomUUID()});
  await other('register',{name:'另一个顾客',password:randomUUID()});
  const {id,version}=(await buyer('shop')).products[0];
  await buyer('favorite',{id,saved:true});
  await buyer('order',{id,version});
  const mine=await buyer('shop');
  assert.equal(mine.orders.length,1);
  assert.equal(mine.orders[0].customer,userName);
  assert.deepEqual(mine.favorites,[id]);
  const all=await admin('shop');
  assert.equal(all.customers.length,2);
  assert.equal(all.orders.length,1);
  const orderId=mine.orders[0].id;
  await buyer('return',{id:orderId,reason:'测试尺码不合适'});
  const requested=(await admin('shop?view=overview')).orders[0];
  assert.equal(requested.status,'requested');
  assert.deepEqual(Object.keys(requested.check).sort(),['at','findings','level']);
  assert.equal(requested.check.level,'pass');
  assert.ok(Array.isArray(requested.check.findings));
  await admin('review-returns',{ids:[orderId]});
  assert.equal((await admin('shop')).orders[0].check.level,'pass');
  await admin('decision',{id:orderId,accept:true});
  assert.equal((await admin('shop')).orders[0].status,'returned');
  const returned=(await buyer('shop?view=overview')).orders[0];
  assert.equal(returned.status,'returned');
  assert.equal(Object.hasOwn(returned,'check'),false);
  for(const visit of [other,guest]){
    const view=await visit('shop');
    for(const key of ['orders','customers','favorites'])assert.deepEqual(view[key],[]);
  }
  await admin('state?hours=6');
  await admin('report?hours=24');
  await buyer('logout',{});
  assert.deepEqual((await buyer('shop')).orders,[]);
  const snap=defense.snapshot();
  assert.equal(snap.totals.blocked,0);
  assert.equal(snap.totals.serverErrors,0);
  assert.equal(snap.active,0);
  for(const value of privateValues)assert.ok(value && !JSON.stringify(snap).includes(value));
});

test('回环 HTTPS 代理联调 · 核对代理头、同源提交、HEAD 和独立客户额度',async t=>{
  const origin='https://store.example';
  const app=workspace({filename:':memory:',ai:{},interval:0,origin});
  const defense=protect(app,{origin,now:()=>0});
  const {server}=app;
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  const api='/api/revive/';
  const call=(path,{extra={},data,method=data?'POST':'GET'}={})=>new Promise((resolve,reject)=>{
    const headers={host:'store.example','x-real-ip':'192.0.2.20','x-forwarded-proto':'https',
      origin,'content-type':'application/json',...extra};
    const req=request({host:'127.0.0.1',port:server.address().port,path,method,headers},res=>{
      let body='';
      res.setEncoding('utf8').on('data',s=>body+=s);
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
      res.on('error',reject);
    });
    req.on('error',reject);
    req.end(JSON.stringify(data));
  });
  for(const extra of [{host:'invalid.example'},{'x-forwarded-proto':'http'},{'x-real-ip':'bad'},
    {'x-real-ip':'192.0.2.2, 192.0.2.3'},{'x-real-ip':'fe80::1%eth0'}]){
    assert.equal((await call(api+'session',{extra})).status,403);
  }
  assert.equal(defense.snapshot().peers,1);
  assert.equal(JSON.parse((await call(api+'session')).body).online,true);
  assert.equal((await call(api+'register',{data:{},extra:{origin:'https://other.example'}})).status,403);
  const setup=await call(api+'setup',{data:{name:'线上店主',key:app.auth.setupKey,password:randomUUID()}});
  assert.equal(setup.status,200);
  const cookie=setup.headers['set-cookie'][0];
  assert.match(cookie,/^__Host-revive=.*; Secure$/);
  const extra={cookie:cookie.split(';')[0]};
  for(const [path,status] of [['/',302],['/favicon.ico',204],['/revive.html',200],[api+'session',200],
    [api+'shop?view=overview',200],[api+'state?hours=6',200],[api+'report?hours=24',200]]){
    const result=await call(path,{method:'HEAD',extra});
    assert.equal(result.status,status,path);
    assert.equal(result.body,'');
  }
  for(let i=0;i<5;i++){
    const guest={'x-real-ip':'2001:db8::1','x-forwarded-for':'192.0.2.'+(i+1)};
    assert.equal((await call(api+'state',{extra:guest})).status,401);
  }
  assert.equal((await call(api+'state',{extra:{'x-real-ip':'2001:0db8:0:0::1'}})).status,429);
  assert.equal((await call(api+'state',{extra})).status,200);
  const snap=defense.snapshot();
  assert.equal(snap.peers,3);
  assert.equal(snap.active,0);
  assert.doesNotMatch(JSON.stringify(snap),/192\.0\.2\.|2001:|线上店主|__Host-revive/);
});
