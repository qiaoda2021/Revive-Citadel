import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {setImmediate as tick} from 'node:timers/promises';
import {protect} from './defend.mjs';
import {createPolicy} from './policy.mjs';

// Synthetic HTTP/1 requests only. The DNS name is a test label; connections
// always go to the ephemeral server on this machine.
async function fixture(t,options={}){
  const seen=[];
  const server=createServer({highWaterMark:2048},async(req,res)=>{
    const row={action:req.url,method:req.method};
    seen.push(row);
    const chunks=[];
    for await(const part of req)chunks.push(part);
    row.data=Buffer.concat(chunks);
    res.end('{}');
  });
  const auth={current:()=>({role:'owner',id:1})};
  const control=protect({server,auth},options);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections()}));
  const port=server.address().port;
  const origin=options.origin||'http://127.0.0.1:'+port;
  const front=options.origin?{host:new URL(origin).host,'x-real-ip':'192.0.2.1','x-forwarded-proto':'https'}:{};
  function send(action,{extra={},data,write,signal}={}){
    const method=data===undefined?'GET':'POST';
    const headers={...front,...(data!==undefined?{
      origin,'content-type':'application/json','content-length':String(Buffer.byteLength(data))
    }:{}),...extra};
    return new Promise((resolve,reject)=>{
      const out=request({host:'127.0.0.1',port,path:'/api/revive/'+action,headers,method,agent:false,
        signal:signal??AbortSignal.timeout(8000)},res=>{
        const chunks=[];
        res.on('data',part=>chunks.push(part));
        res.once('error',reject);
        res.once('end',()=>resolve({status:res.statusCode,headers:res.headers,
          body:JSON.parse(Buffer.concat(chunks).toString())}));
      });
      out.once('error',reject);
      if(write)write(out);else out.end(data);
    });
  }
  return {control,seen,send,origin,server};
}

test('策略为正常浏览预留名额，半途离开与接收超时都释放待接收计数',()=>{
  const {admit,control}=createPolicy({now:()=>0});
  const uploads=Array.from({length:48},(_,i)=>admit('p'+Math.floor(i/8),'write',true));
  assert.equal(admit('new','write',true).status,503);
  assert.ok(uploads.every(lease=>lease.finish));
  const read=admit('p0','read');
  assert.equal(read.ready(),undefined);
  uploads[8].finish(0);
  assert.equal(admit('p0','write',true).status,429);
  for(const upload of uploads){
    upload.finish(408,'request');
    upload.finish(408,'request');
  }
  read.finish(200);
  const snap=control.snapshot();
  assert.equal(snap.active,0);
  assert.equal(snap.totals.aborted,1);
  assert.equal(snap.totals.blocked,49);
  assert.equal(snap.totals.completed,1);
  assert.equal(snap.totals.serverErrors,0);
  assert.equal(snap.events.filter(r=>r.kind==='request'&&r.group==='invalid'&&r.status===408).length,47);
  admit('new','write',true).finish(0);
});

test('接收中的账号请求不占处理名额，完整请求仍受四个账号并发上限保护',()=>{
  const {admit,control}=createPolicy({now:()=>0});
  const arrivals=Array.from({length:5},(_,i)=>admit(String(i),'account',true));
  const normal=admit('legitimate','account',true);
  assert.equal(normal.ready(),undefined);
  for(const lease of arrivals.slice(0,3)){
    assert.equal(lease.ready(),undefined);
    assert.equal(lease.ready(),undefined);
  }
  assert.deepEqual(arrivals[3].ready(),{status:503,retry:1});
  assert.equal(control.snapshot().active,5);
  normal.finish(200);
  assert.equal(arrivals[4].ready(),undefined);
  for(const lease of arrivals)lease.finish(200);
  const {active,totals}=control.snapshot();
  assert.equal(active,0);
  assert.equal(totals.received,6);
  assert.equal(totals.completed,5);
  assert.equal(totals.blocked,1);
  assert.equal(totals.serverErrors,0);
});

test('前置地址、协议和代理凭据头各只允许一个；不同来源即便在 GET 也不交给业务',async t=>{
  const {send,seen,origin}=await fixture(t,{origin:'https://shop.example.test'});
  for(const extra of [
    {'x-real-ip':['192.0.2.1','192.0.2.1']},{'x-forwarded-proto':['https','https']},
    {'x-revive-proxy':['demo','demo']},{origin:'https://other.example.test'}
  ])assert.equal((await send('session',{extra})).status,403);
  assert.equal(seen.length,0);
  assert.equal((await send('session',{extra:{origin,'sec-fetch-site':'same-origin'}})).status,200);
  assert.equal(seen.length,1);
});

test('单值身份、来源和类型必须明确，重复会话保持 401，正常多项 Cookie 可用',async t=>{
  const {send,origin,seen,control}=await fixture(t);
  for(const [extra,status] of [
    [{'content-type':['application/json','application/json']},415],
    [{'x-revive-user':['1','1']},403],[{origin:[origin,origin]},403],
    [{'sec-fetch-site':'cross-site'},403],[{'sec-fetch-site':['same-origin','same-origin']},403]
  ])assert.equal((await send('order',{data:'{}',extra})).status,status);
  assert.equal((await send('order',{data:'{}',extra:{cookie:'revive_local=one; revive_local=two'}})).status,401);
  assert.equal((await send('order',{data:'{}',extra:{cookie:'revive_ready=one; revive_ready=two'}})).status,401);
  assert.equal(seen.length,0);
  assert.equal(control.snapshot().totals.blocked,5);
  assert.equal((await send('order',{data:'{"id":1,"version":1}',extra:{cookie:'other=1; revive_local=demo','x-revive-user':'12'}})).status,200);
  assert.equal(seen.length,1);
});

test('限定请求路径、方法和 UTF-8，请求体中的无效字节在业务前拒绝',async t=>{
  const {send,seen,control}=await fixture(t);
  assert.equal((await send('session?')).status,400);
  assert.equal((await send('order',{data:'{}',extra:{'x-http-method-override':'GET'}})).status,400);
  assert.equal((await send('order',{data:Buffer.from([34,255,34])})).status,400);
  assert.equal(seen.length,0);
  assert.equal(control.snapshot().totals.blocked,3);
});

test('十万字节上限的分片内容只交付一次，跨缓冲区的多字节文字保持原样',async t=>{
  const {send,seen,control}=await fixture(t);
  const data=Buffer.from('{"x":"甲'+'z'.repeat(99989)+'"}');
  assert.equal(data.length,100000);
  const result=await send('check',{data,write(out){
    out.write(data.subarray(0,7));
    setImmediate(()=>out.end(data.subarray(7)));
  }});
  assert.equal(result.status,200);
  assert.deepEqual(seen,[{method:'POST',action:'/api/revive/check',data}]);
  assert.equal(control.snapshot().active,0);
  assert.equal((await send('check',{data:Buffer.concat([data,Buffer.from(' ')])})).status,413);
  assert.equal(seen.length,1);
});

test('账号、业务、复核入口超时拒绝，释放额度且每次只记一条 408，健康请求仍可完成',async t=>{
  const {send,seen,control}=await fixture(t,{bodyTimeout:150,analyze:()=>({})});
  control.approve(control.prepare());
  for(const action of ['login','order','check','defense-review']){
    const result=await send(action,{data:'{"x":"local-sample"}',write:out=>out.write('{"x":')});
    assert.equal(result.status,408);
    assert.equal(result.headers.connection,'close');
    assert.equal(result.headers['cache-control'],'no-store');
    assert.deepEqual(Object.keys(result.body),['error']);
  }
  assert.equal(seen.length,0);
  const {active,totals,profile}=control.snapshot();
  assert.equal(active,0);
  assert.equal(profile,'guarded');
  assert.equal(totals.blocked,4);
  assert.equal(totals.serverErrors,0);
  const feed=(await send('defense?hours=6')).body;
  assert.equal(feed.counts.request,4);
  assert.ok(feed.latest.every(event=>event.group==='invalid'&&event.status===408));
  assert.doesNotMatch(JSON.stringify(feed),/local-sample|127\.0\.0\.1/);
  assert.equal((await send('order',{data:'{"id":1,"version":1}'})).status,200);
  assert.equal(seen.length,1);
});

test('接收期间失去连接，不交付写入，既不误报 408 也不滞留名额',async t=>{
  const {send,seen,control,server}=await fixture(t);
  const stop=new AbortController();
  const closed=new Promise(resolve=>server.once('request',req=>{
    req.socket.once('close',resolve);
    stop.abort();
  }));
  await assert.rejects(send('order',{data:'{}',signal:stop.signal,write:out=>out.write('{')}),{name:'AbortError'});
  await closed;
  await tick();
  const {active,totals}=control.snapshot();
  assert.equal(active,0);
  assert.equal(totals.aborted,1);
  assert.equal(totals.blocked,0);
  assert.equal(seen.length,0);
});

test('三种顾客写入在转交前检查字段和类型，拒绝事件不含原文',async t=>{
  let time=0;
  const {send,seen,control}=await fixture(t,{now:()=>time});
  const cases=[
    ['order','{}'],['order','null'],['order','[]'],['order','{"id":1,'],
    ['order','{"id":1,"version":3,"uid":4}'],
    ['order','{"id":1,"version":3,"cents":1200}'],
    ['order','{"id":1,"version":3,"stock":4}'],
    ['order','{"id":"1","version":3}'],['order','{"id":1,"version":false}'],
    ['order','{"id":1.0000000000000001,"version":3}'],
    ['order','{"id":9007199254740992,"version":3}'],
    ['order','{"id":1,"version":0}'],['order','{"id":1,"version":2,"version":3}'],
    ['order','{"id":1,"\\u0069d":2,"version":3}'],
    ['favorite','{"id":4,"saved":1}'],['favorite','{"id":-1,"saved":false}'],
    ['favorite','{"id":4,"saved":true,"user":"private-example"}'],
    ['return','{"id":1,"reason":"private-example","accept":true}'],
    ['return','{"id":1,"reason":["private-example"]}'],
    ['return','{"reason":"private-example","id":1,"reason":"a"}']
  ];
  for(const [action,data] of cases){
    time+=31000;
    const result=await send(action,{data});
    assert.equal(result.status,400,action);
    assert.equal(result.headers['cache-control'],'no-store');
    assert.deepEqual(Object.keys(result.body),['error']);
    assert.doesNotMatch(JSON.stringify(result.body),/private-example/);
  }
  assert.equal(seen.length,0);
  const {totals,active}=control.snapshot();
  assert.equal(active,0);
  assert.equal(totals.blocked,cases.length);
  assert.equal(totals.serverErrors,0);
  const feed=(await send('defense?hours=6')).body;
  assert.equal(feed.total,cases.length);
  assert.equal(feed.counts.request,cases.length);
  assert.ok(feed.latest.every(e=>e.kind==='request'&&e.status===400&&e.group==='invalid'));
  assert.doesNotMatch(JSON.stringify(feed),/private-example|reason|cents|saved/);
});

test('下单可带一个规范操作编号，拒绝重复键、额外字段和混入其他顾客操作的编号',async t=>{
  let time=0;
  const {send,seen,control}=await fixture(t,{now:()=>time});
  const operationId='9a83b201-675d-48cd-ae1f-1a59c3ae0bc1';
  const order={id:1,version:2,operationId};
  const invalid=[null,1,[operationId],'',operationId.toUpperCase(),operationId+'\n',
    operationId.slice(1),operationId.replace('-48cd','-58cd'),operationId.replace('-ae1f','-ce1f')];
  const cases=[
    ...invalid.map(value=>['order',JSON.stringify({...order,operationId:value})]),
    ['order',JSON.stringify({...order,cents:1})],
    ['order',JSON.stringify({...order,version:0})],
    ['order',JSON.stringify({id:1,operationId})],
    ['order',`{"id":1,"id":1,"version":2,"operationId":"${operationId}"}`],
    ['order',`{"id":1,"version":2,"operationId":"a","operat\\u0069onId":"${operationId}"}`],
    ['favorite',JSON.stringify({id:1,saved:true,operationId})],
    ['return',JSON.stringify({id:1,reason:'换款',operationId})]
  ];
  for(const [action,data] of cases){
    time+=31000;
    assert.equal((await send(action,{data})).status,400);
  }
  assert.equal(seen.length,0);
  const data=Buffer.from(JSON.stringify(order));
  assert.equal((await send('order',{data})).status,200);
  assert.deepEqual(seen,[{method:'POST',action:'/api/revive/order',data}]);
  const snap=control.snapshot();
  assert.equal(snap.totals.blocked,cases.length);
  assert.equal(JSON.stringify(snap).includes(operationId),false);
});

test('正常下单、取消收藏和分片退货原样转交一次，说明内容留给商城判断',async t=>{
  const {send,seen,control}=await fixture(t);
  for(const [action,content] of [
    ['order',' { "version": 9007199254740991, "id": 1 }\n'],
    ['favorite','{"saved":false,"id":4}'],
    ['return',JSON.stringify({id:2,reason:'换款："白色" \\ 备注: "id": 2, 14:05\n😊'})],
    ['return','{"id":5,"reason":""}']
  ]){
    const data=Buffer.from(content);
    const result=await send(action,{data,write:out=>{
      out.write(data.subarray(0,20));
      setImmediate(()=>out.end(data.subarray(20)));
    }});
    assert.equal(result.status,200);
    assert.deepEqual(seen.splice(0),[{method:'POST',action:'/api/revive/'+action,data}]);
  }
  assert.equal(control.snapshot().totals.blocked,0);
});

test('不得关闭或放宽接收期限，失效设置不改变原服务',()=>{
  const handler=()=>{};
  const server=createServer(handler);
  for(const bodyTimeout of [0,-1,NaN,'100',10001]){
    assert.throws(()=>protect({server,auth:{current(){}}},{bodyTimeout}),/timeout/);
    assert.deepEqual(server.listeners('request'),[handler]);
  }
});
