import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {setImmediate as tick} from 'node:timers/promises';
import {protect} from './defend.mjs';

const owner={id:17,role:'owner',name:'虚构店主'};
const member={id:29,role:'member',name:'虚构顾客'};
const routes=[
  ...['state?hours=6','report?hours=24','ai-settings'].flatMap(path=>[['GET',path],['HEAD',path]]),
  ...['ai-settings','product','decision','policy','check','patrol','review-returns'].map(path=>['POST',path])
];
const payload='{ "note" : "虚构测试内容" }\n';

// A deliberately unconditional in-memory handler makes every forwarding
// decision observable independently of the real shop's own role checks.
async function fixture(t,current){
  const seen=[];
  const server=createServer(async(req,res)=>{
    const call={method:req.method,path:req.url,body:''};
    seen.push(call);
    req.setEncoding('utf8');
    for await(const part of req)call.body+=part;
    res.writeHead(200,{'X-Owner-Fixture':'yes'});
    res.end('fixture-only');
  });
  let time=0;
  const control=protect({server,auth:{current}},{now:()=>time});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections()}));
  const port=server.address().port;
  function send(method,path,claimed,signal){
    // Keep independent cases outside one another's cooldown windows.
    time+=31000;
    const headers={};
    if(claimed!==undefined)headers['X-Revive-User']=String(claimed);
    if(method==='POST')Object.assign(headers,{
      origin:'http://127.0.0.1:'+port,'content-type':'application/json','content-length':Buffer.byteLength(payload)
    });
    return new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port,method,path:'/api/revive/'+path,headers,
        agent:false,signal:signal??AbortSignal.timeout(8000)},res=>{
        let body='';
        res.setEncoding('utf8');
        res.on('data',part=>{body+=part});
        res.once('error',reject);
        res.once('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
      });
      req.once('error',reject);
      req.end(method==='POST'?payload:undefined);
    });
  }
  return {send,seen,control};
}

function denied(reply,expected,method){
  assert.equal(reply.status,expected);
  assert.equal(reply.headers['cache-control'],'no-store');
  assert.equal(reply.headers['x-owner-fixture'],undefined);
  if(method==='HEAD')assert.equal(reply.body,'');
  else assert.deepEqual(Object.keys(JSON.parse(reply.body)),['error']);
  assert.doesNotMatch(reply.body,/虚构|fixture-only|private-session/);
}

test('店主专用接口逐项核验身份，普通权限拒绝不计为拦截，店主请求只交付一次',async t=>{
  let identity;
  const {send,seen,control}=await fixture(t,async()=>identity);
  for(const [method,path] of routes){
    for(const [user,claimed,status] of [[null,owner.id,401],[undefined,undefined,401],
      [member,member.id,403],[member,undefined,403],[owner,member.id,401]]){
      identity=user;
      denied(await send(method,path,claimed),status,method);
      assert.equal(seen.length,0,method+' '+path);
    }
    identity=owner;
    for(const claimed of [undefined,owner.id]){
      const reply=await send(method,path,claimed);
      assert.equal(reply.status,200,method+' '+path);
      assert.equal(reply.body,method==='HEAD'?'':'fixture-only');
      assert.deepEqual(seen.splice(0),[{method,path:'/api/revive/'+path,body:method==='POST'?payload:''}]);
    }
  }
  const {totals,active}=control.snapshot();
  assert.equal(active,0);
  assert.equal(totals.blocked,0);
  assert.equal(totals.completed,totals.received);
  const feed=JSON.parse((await send('GET','defense?hours=24')).body);
  assert.equal(feed.total,0);
  assert.deepEqual(feed.latest,[]);
});

test('身份服务异常或身份结构无效时停止交付，恢复后可继续使用',async t=>{
  let lookup;
  const {send,seen,control}=await fixture(t,()=>lookup());
  const faults=[()=>{throw Error('private-session')},async()=>{throw Error('private-session')},
    ()=>({...owner,id:0}),()=>({...owner,id:'17'}),()=>({...owner,id:Number.MAX_SAFE_INTEGER+1}),
    ()=>({...owner,role:'unknown'})];
  for(lookup of faults){
    for(const [method,path] of [['GET','state'],['HEAD','report'],['POST','product']]){
      denied(await send(method,path),503,method);
    }
  }
  assert.equal(seen.length,0);
  assert.equal(control.snapshot().totals.serverErrors,faults.length*3);
  assert.equal(control.snapshot().totals.blocked,0);
  lookup=()=>owner;
  assert.equal((await send('POST','product')).status,200);
  assert.equal(seen.length,1);
});

test('异步核验期间客户端断开，迟到的店主身份不会触发写入或占用额度',{timeout:10000},async t=>{
  const started=Promise.withResolvers(),lookup=Promise.withResolvers();
  const {send,seen,control}=await fixture(t,req=>{
    started.resolve(req.socket);
    return lookup.promise;
  });
  const controller=new AbortController();
  const pending=send('POST','decision',owner.id,controller.signal);
  const socket=await Promise.race([started.promise,pending.then(()=>assert.fail('未等待身份服务'))]);
  const closed=once(socket,'close');
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await closed;
  lookup.resolve(owner);
  await tick();
  const {active,totals}=control.snapshot();
  assert.equal(seen.length,0);
  assert.equal(active,0);
  assert.equal(totals.aborted,1);
  assert.equal(totals.blocked,0);
});
