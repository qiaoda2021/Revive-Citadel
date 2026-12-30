import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter,once} from 'node:events';
import {protect} from './defend.mjs';
import {validShop} from './egress.mjs';

const member={id:2,name:'模拟用户',role:'member'};
const owner={id:1,role:'owner'};
const empty=()=>({products:[],orders:[],customers:[],favorites:[]});
const order={id:7,product:1,cents:100,name:'模拟商品',customer:member.name,uid:2,at:42,status:'placed',reason:''};
const shop=()=>({...empty(),orders:[order],favorites:[1]});

async function start(t,handler,current=()=>member,options={}){
  const server=createServer(handler);
  const workspace={server,auth:{current}};
  const control=protect(workspace,options);
  assert.throws(()=>protect(workspace));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  const base='http://127.0.0.1:'+server.address().port;
  const request=(action,init)=>fetch(base+'/api/revive/'+action,init);
  return {control,base,request};
}

test('出站数据合约覆盖三种角色，异常整批拒绝',()=>{
  assert.equal(validShop(empty(),null),true);
  assert.equal(validShop(shop(),member),true);
  assert.equal(validShop({...shop(),favorites:[]},owner),true);
  assert.equal(validShop(shop(),owner),false);
  assert.equal(validShop(shop(),null),false);
  assert.equal(validShop({...empty(),favorites:[1]},null),false);
  assert.equal(validShop({...empty(),extra:true},owner),false);
  assert.equal(validShop({...shop(),orders:[order,{...order,uid:3}]},member),false);
  assert.equal(validShop({...shop(),orders:[{...order,customer:'另一位'}]},member),false);
  assert.equal(validShop({...empty(),orders:[{...order,extra:1}]},owner),false);
  assert.equal(validShop({...shop(),customers:[{id:2,name:'样本'}]},member),false);
  const hidden={...empty(),products:[{id:1,name:'样本',active:false,version:1,cents:100,stock:2}]};
  assert.equal(validShop(hidden,member),false);
  assert.equal(validShop(hidden,owner),true);
});

test('只有店主可查看退货检查，逐层拒绝多余字段和无效值',()=>{
  const check={at:43,level:'review',findings:['请复核']};
  const reviewed=(value,status='requested')=>({...empty(),orders:[{...order,status,reason:status==='placed'?'':'换货',check:value}]});
  for(const level of ['pass','review','block']){
    assert.equal(validShop(reviewed({...check,level}),owner),true);
  }
  assert.equal(validShop(reviewed(check),member),false);
  assert.equal(validShop(reviewed(check),null),false);
  assert.equal(validShop(reviewed(check,'placed'),owner),false);
  for(const bad of [null,{}, {...check,token:'sample'}, {...check,at:0}, {...check,level:'unknown'},
    {...check,findings:[{text:'sample'}]}, {...check,findings:['x'.repeat(501)]},
    {...check,findings:Array(33).fill('sample')}]){
    assert.equal(validShop(reviewed(bad),owner),false);
  }
});

test('商城总览和 HEAD 使用相同的响应校验，未知参数及错误方法不进入业务层',async t=>{
  let value=shop(),calls=0;
  const {request}=await start(t,(_req,res)=>{
    calls++;
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(value));
  });
  const head={method:'HEAD'};
  assert.deepEqual(await (await request('shop?view=overview')).json(),value);
  const result=await request('shop?view=overview',head);
  assert.equal(result.status,200);
  assert.equal(await result.text(),'');
  value={...shop(),orders:[{...order,uid:3}]};
  assert.equal((await request('shop',head)).status,502);
  assert.equal((await request('shop?view=overview')).status,502);
  assert.equal((await request('shop?view=orders')).status,400);
  assert.equal((await request('shop?view=overview&extra=1')).status,400);
  assert.equal((await request('review-returns',head)).status,405);
  assert.equal(calls,4);
});

test('商城响应先验后发，拒绝时不返回任何上游内容或额外响应头',async t=>{
  let value=shop();
  const {request,control}=await start(t,(_req,res)=>{
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','X-Sample':'not-for-export'});
    res.end(typeof value==='string'?value:JSON.stringify(value));
  });
  const success=await request('shop');
  assert.equal(success.status,200);
  assert.equal(success.headers.get('cache-control'),'no-store');
  assert.deepEqual(await success.json(),value);
  for(const invalid of [{...shop(),orders:[order,{...order,uid:9}]},'invalid-data',null,{...shop(),extra:'sample-only'}]){
    value=invalid;
    const rejected=await request('shop');
    assert.equal(rejected.status,502);
    assert.equal(rejected.headers.has('x-sample'),false);
    assert.deepEqual(Object.keys(await rejected.json()),['error']);
  }
  const snap=control.snapshot();
  assert.equal(snap.totals.blocked,4);
  assert.equal(snap.totals.completed,1);
  assert.equal(snap.totals.alerts,5);
  assert.doesNotMatch(JSON.stringify(snap),/样本|模拟|sample-only|invalid-data|127\.0\.0\.1/);
});

test('未完成、流式、非 JSON 和超出响应上限的商城结果不交付',async t=>{
  let send;
  const {request}=await start(t,(_req,res)=>send(res));
  for(const action of [
    r=>r.writeHead(200,{'Content-Type':'application/json'}),
    r=>r.write('partial'),
    r=>r.writeHead(200,{'Content-Type':'text/plain'}).end('{}'),
    r=>r.writeHead(200,{'Content-Type':'application/json'}).end(' '.repeat(4194305))
  ]){
    send=action;
    const response=await request('shop');
    assert.equal(response.status,502);
    assert.deepEqual(Object.keys(await response.json()),['error']);
  }
});

test('入口只允许约定的请求格式、来源和大小，拦截发生在业务处理前',async t=>{
  let calls=0;
  const {request,base,control}=await start(t,(_req,res)=>{calls++;res.end('ok')},()=>owner);
  const post={method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'};
  assert.equal((await request('state?hours=6')).status,200);
  assert.equal((await request('check',post)).status,200);
  assert.equal((await request('policy',{...post,headers:{'Content-Type':'application/json'}})).status,403);
  assert.equal((await request('check',{...post,headers:{Origin:base}})).status,415);
  assert.equal((await request('order',{...post,body:' '.repeat(8193)})).status,413);
  assert.equal((await request('session',post)).status,405);
  assert.equal((await request('report?hours=12')).status,400);
  assert.equal(calls,2);
  assert.equal(control.snapshot().totals.blocked,5);
  assert.equal((await request('session')).status,200);
});

test('服务层拒绝计入独立冷却窗口，本地代理标头不作为来源，公开页仍可访问',async t=>{
  let now=0,calls=0;
  const {request,base,control}=await start(t,(req,res)=>{
    calls++;
    res.statusCode=req.url.includes('/state')?403:200;
    res.end();
  },()=>owner,{now:()=>now});
  for(let i=0;i<5;i++){
    const ip='192.0.2.'+(i+1);
    const headers={'X-Forwarded-For':ip,'X-Real-IP':ip,'X-Forwarded-Proto':'https'};
    assert.equal((await request('state',{headers})).status,403);
  }
  assert.equal(control.snapshot().peers,1);
  const limited=await request('state');
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get('retry-after'),'30');
  assert.equal(calls,5);
  assert.equal((await fetch(base+'/revive')).status,200);
  now=30000;
  assert.equal((await request('state')).status,403);
  assert.equal(control.snapshot().active,0);
});

test('不合法的 HTTPS 站点配置不会启用代理模式或替换请求处理器',()=>{
  const original=()=>{};
  const server=createServer(original);
  for(const origin of ['http://store.example','https://store.example/','https://store.example/path',null]){
    assert.throws(()=>protect({server,auth:{current(){}}},{origin}));
    assert.deepEqual(server.listeners('request'),[original]);
  }
});

test('非回环来源、缺失代理头或重复 Host 不能声明客户地址',async()=>{
  let calls=0;
  const server=createServer(()=>{calls++});
  const control=protect({server,auth:{current:()=>null}},{origin:'https://store.example'});
  const [dispatch]=server.listeners('request');
  const host='store.example';
  const headers={host,'x-real-ip':'192.0.2.20','x-forwarded-proto':'https'};
  // Synthetic sockets only. No connection to a non-loopback address.
  for(const [remoteAddress,extra,hosts] of [
    ['192.0.2.10',{},[host]],['127.0.0.1',{'x-real-ip':undefined},[host]],
    ['127.0.0.1',{'x-forwarded-proto':undefined},[host]],['127.0.0.1',{},[host,host]]
  ]){
    const req={method:'GET',url:'/api/revive/session',socket:{remoteAddress},
      headers:{...headers,...extra},headersDistinct:{host:hosts}};
    const res=new EventEmitter();
    res.writeHead=code=>{res.statusCode=code};
    res.end=()=>res.emit('finish');
    await dispatch(req,res);
    assert.equal(res.statusCode,403);
  }
  assert.equal(calls,0);
  assert.equal(control.snapshot().peers,2);
  assert.equal(control.snapshot().totals.blocked,4);
});

test('不接管已有多处理器服务',()=>{
  const server=createServer(()=>{});
  server.on('request',()=>{});
  assert.throws(()=>protect({server,auth:{current(){}}}));
  assert.equal(server.listenerCount('request'),2);
});

test('写入后的状态刷新保留单独额度，入口与响应计数互斥',async t=>{
  const {request,base,control}=await start(t,(_req,res)=>res.end('{}'),()=>owner,{now:()=>0});
  for(let i=0;i<8;i++){
    const response=await request('policy',{method:'POST',body:'{}',headers:{Origin:base,'Content-Type':'application/json'}});
    assert.equal(response.status,200);
  }
  assert.equal((await request('report')).status,429);
  assert.equal((await request('state?hours=24')).status,200);
  const {totals,active}=control.snapshot();
  assert.equal(totals.received,totals.completed+totals.blocked+totals.aborted+active);
});

test('加严观察期内应用错误触发自动回退，标准入口检查继续拦截',async t=>{
  const {request,control}=await start(t,()=>{throw Error('local fixture')});
  control.approve(control.prepare());
  for(let i=0;i<3;i++){
    const r=await request('session');
    assert.equal(r.status,500);
    assert.doesNotMatch(await r.text(),/fixture/);
  }
  assert.equal(control.snapshot().profile,'normal');
  assert.equal(control.snapshot().events.at(-1).kind,'health-rollback');
  assert.equal((await request('session',{method:'POST'})).status,405);
});
