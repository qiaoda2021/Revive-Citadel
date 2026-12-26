import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {startLab} from './lab.mjs';
import {startAgent} from './agent.mjs';
import {protect} from '../defend.mjs';

async function lab(t){
  const system=await startLab();
  const {store}=system;
  t.after(system.close);
  assert.notEqual(system.agent.pid,store.pid);
  function client(){
    let cookie='';
    const call=async(path,data,status=200)=>{
      const {agent}=system;
      const headers={cookie};
      if(data)Object.assign(headers,{origin:agent.url,'content-type':'application/json'});
      const response=await fetch(agent.url+'/api/revive/'+path,{
        method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined,redirect:'error'});
      assert.equal(response.status,status,path);
      const session=response.headers.get('set-cookie');
      if(session){
        assert.ok(session.startsWith(store.pair.cookieName+'=')&&session.includes('HttpOnly'));
        cookie=session.split(';')[0];
      }
      if(path==='session')assert.equal(response.headers.get('x-revive-defense'),'1');
      if(path.startsWith('report'))assert.match(response.headers.get('content-disposition'),/^attachment/);
      if(path.startsWith('defense'))assert.equal(response.headers.get('cache-control'),'no-store');
      return response.json();
    };
    return call;
  }
  return Object.assign(system,{client});
}

test('商城无前端注入，代理与店铺分进程，私有源站拒绝直连',async t=>{
  const {agent,store}=await lab(t);
  const direct=await fetch('http://127.0.0.1:'+store.pair.port+'/api/revive/session');
  assert.equal(direct.status,403);
  for(const [path,file] of [['/revive','index.html'],['/revive/app.css','app.css'],['/revive/app.js','app.js']]){
    const res=await fetch(agent.url+path);
    assert.equal(res.status,200);
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(readFileSync(
      new URL('../../Citadel_Workbench/live/'+file,import.meta.url))));
    assert.match(res.headers.get('content-security-policy'),/connect-src 'self'/);
  }
  const head=await fetch(agent.url+'/api/revive/shop',{method:'HEAD'});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal((await agent.command('status')).totals.blocked,0);
});

test('代理重启保留店铺会话、成交价、收藏、独立历史和退货流程，策略可撤回',async t=>{
  const system=await lab(t);
  const owner=system.client(),member=system.client(),guest=system.client();
  await owner('setup',{key:system.store.setup,name:'验证店主',password:randomUUID()});
  await member('register',{name:'验证顾客',password:randomUUID()});
  await guest('defense',null,401);
  await member('defense',null,403);
  await member('state',null,403);
  assert.equal((await owner('defense')).total,0);
  const product={name:'验证围巾',cents:12900,stock:4,active:true};
  await owner('product',product);
  const [{id,version}]=(await member('shop')).products;
  await member('favorite',{id,saved:true});
  await member('order',{id,version});
  const current=(await owner('shop')).products[0];
  await owner('product',{...current,cents:16900});
  const execute=system.agent.command;
  assert.equal((await execute('status')).totals.blocked,0);
  const plan=await execute('test');
  const {version:v}=await execute('approve '+plan.approval);
  assert.equal((await owner('defense')).profile,'guarded');
  await execute('undo '+v);
  assert.equal((await owner('defense')).profile,'normal');
  await guest('state?hours=12',null,400);
  assert.equal((await owner('defense')).total,1);
  const agentPid=system.agent.pid,storePid=system.store.pid,url=system.agent.url;
  await system.restart();
  assert.notEqual(system.agent.pid,agentPid);
  assert.equal(system.store.pid,storePid);
  assert.equal(system.agent.url,url);
  assert.equal((await member('session')).user.role,'member');
  const mine=await member('shop');
  assert.deepEqual(mine.favorites,[id]);
  assert.equal(mine.orders.length,1);
  assert.equal(mine.orders[0].cents,product.cents);
  assert.equal(mine.products[0].cents,16900);
  assert.equal(mine.products[0].stock,3);
  assert.equal((await guest('shop')).orders.length,0);
  const order=mine.orders[0].id;
  await member('return',{id:order,reason:'尺码不合适'});
  await owner('decision',{id:order,accept:true});
  assert.equal((await member('shop')).orders[0].status,'returned');
  assert.equal((await owner('shop')).products[0].stock,4);
  assert.ok((await owner('report?hours=24')).activity.length>0);
  const data=await owner('defense?hours=6');
  assert.equal(data.total,1);
  assert.equal(data.latest[0].kind,'request');
  assert.equal((await system.agent.command('status')).totals.blocked,0);
  assert.doesNotMatch(JSON.stringify(data),/验证|revive_lab_|127\.0\.0\.1|hours=12/);
  await owner('logout',{});
  await owner('defense',null,401);
});

test('店铺失联不会被误算为拦截，代理仍执行入口检查',async t=>{
  const {client,agent,store}=await lab(t);
  const owner=client();
  await owner('setup',{key:store.setup,name:'验证店主',password:randomUUID()});
  await store.close();
  for(const path of ['shop','session','defense']){
    assert.deepEqual(Object.keys(await owner(path,null,503)),['error']);
  }
  assert.equal((await agent.command('status')).totals.blocked,0);
  await owner('state?hours=12',null,400);
  assert.equal((await agent.command('status')).totals.blocked,1);
});

test('独立受控副本中，异常商城响应不会发给顾客，业务故障与防御阻断分开计数',async t=>{
  let hits=0,unavailable=false,invalid=true;
  const fixture=createServer((req,res)=>{
    hits++;
    res.setHeader('X-Private','private-test');
    if(unavailable){res.writeHead(503);res.end('unavailable-private');return}
    res.setHeader('Content-Type','application/json');
    const customers=invalid?[{id:2,name:'未授权虚构顾客'}]:[];
    res.end(JSON.stringify({products:[],customers,orders:[],favorites:[]}));
  });
  fixture.listen(0,'127.0.0.1');
  await once(fixture,'listening');
  const agent=await startAgent({port:fixture.address().port,secret:randomBytes(32).toString('base64url'),
    cookieName:'revive_lab_0123456789abcdef',available:()=>true});
  t.after(async()=>{await agent.close();fixture.close()});
  const path=agent.url+'/api/revive/shop';
  assert.equal((await fetch(path+'?view=unsupported')).status,400);
  assert.equal(hits,0);
  const rejected=await fetch(path);
  assert.equal(rejected.status,502);
  assert.equal(rejected.headers.get('x-private'),null);
  assert.doesNotMatch(await rejected.text(),/虚构顾客|customers/);
  assert.equal((await fetch(path,{method:'HEAD'})).status,502);
  invalid=false;
  assert.equal((await fetch(path)).status,200);
  unavailable=true;
  const error=await fetch(path);
  assert.equal(error.status,503);
  assert.doesNotMatch(await error.text(),/unavailable-private/);
  const {totals,events}=agent.policy.snapshot();
  assert.equal(totals.blocked,3);
  assert.equal(events.filter(e=>e.kind==='egress').length,2);
  assert.equal(hits,4);
});

test('异步身份服务异常时，商城和拦截明细都拒绝交付且不新增拦截',async t=>{
  const server=createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({products:[],customers:[],orders:[],favorites:[]}));
  });
  const policy=protect({server,auth:{current:async()=>{throw Error('private-test')}}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  for(const path of ['shop','defense']){
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/revive/'+path);
    assert.equal(response.status,503);
    assert.doesNotMatch(await response.text(),/private-test|customers|latest/);
  }
  assert.equal(policy.snapshot().totals.blocked,0);
});
