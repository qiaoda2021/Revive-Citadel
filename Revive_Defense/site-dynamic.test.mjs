import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {buffer} from 'node:stream/consumers';
import {startSite} from './site/server.mjs';
import {preflight} from './site/trial.mjs';
import {dynamicPlan} from './site/dynamic.mjs';
import {records} from './site/records.mjs';

const host='127.0.0.1';
const dynamic={identityPath:'/internal/identity',cookieName:'__Host-session',pages:['/']};
const writes=['POST','PUT','PATCH','DELETE'];
const manifest={
  version:1,kind:'node',site:{id:'atlas-api',origin:'https://atlas.example.test'},
  routes:[
    {method:'GET',path:'/',access:'public'},
    {method:'GET',path:'/news',access:'public'},
    {method:'GET',path:'/profile',access:'member'},
    ...writes.map(method=>({method,path:'/news',access:'owner'}))
  ]
};
const key=()=>randomBytes(32).toString('base64url');
const empty={passed:0,request:0,integrity:0,limited:0,failure:0,business:0};
const payload='{"title":"演练 private-marker"}';
const json=(res,obj)=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(obj));
const denied=res=>assert.ok(res.status>=400&&res.status<500&&res.status!==429,'应由准入校验拒绝');
async function call(port,path,headers,method='GET',body){
  const req=request({host,port,path,headers,method,agent:false,signal:AbortSignal.timeout(5000)});
  const response=once(req,'response');
  req.end(body);
  const [res]=await response;
  return {status:res.statusCode,headers:res.headers,text:(await buffer(res)).toString()};
}

async function fixture(t,{identity,handle,config=dynamic}={}){
  const member=key(),owner=key(),csrf=key(),proxySecret=key();
  const cookie=dynamic.cookieName+'='+member, authorization='Bearer '+owner;
  const checks=[],calls=[];
  const upstream=createServer(async(req,res)=>{
    const {method,url,headers}=req;
    const entry={method,url,headers,body:(await buffer(req)).toString()};
    if(url===dynamic.identityPath){
      checks.push(entry);
      if(identity)return identity(res,entry);
      const role=headers.cookie===cookie?'member':headers.authorization===authorization?'owner':'guest';
      return json(res,{role});
    }
    calls.push(entry);
    if(handle)return handle(res,entry);
    if(url==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<p>欢迎</p>');
    if(method==='DELETE')return res.writeHead(204).end();
    json(res,{ok:true});
  });
  upstream.listen(0,host);
  await once(upstream,'listening');
  t.after(()=>new Promise(resolve=>{upstream.close(resolve);upstream.closeAllConnections()}));
  const app=await startSite({manifest,dynamic:config,upstreamPort:upstream.address().port,proxySecret,timeoutMs:1000});
  t.after(()=>app.close());
  const front={host:new URL(manifest.site.origin).host,'x-real-ip':'192.0.2.34',
    'x-forwarded-proto':'https','x-revive-proxy':proxySecret};
  const visit=(path,headers={},method,body)=>call(app.port,path,{...front,...headers},method,body);
  const write=(method='POST',headers={},body=payload)=>visit('/news',{
    origin:manifest.site.origin,authorization,'x-csrf-token':csrf,'content-type':'application/json',
    'content-length':String(Buffer.byteLength(body)),...headers
  },method,body);
  async function report(){
    const reply=await call(app.consolePort,'/api/revive/site?hours=6',{authorization:'Bearer '+app.accessCode});
    assert.equal(reply.status,200);
    for(const value of [member,owner,csrf,proxySecret,app.accessCode,front['x-real-ip'],'private-marker']){
      assert.ok(!reply.text.includes(value),'控制台不得记录凭据、访客地址、任意路径或正文');
    }
    const data=JSON.parse(reply.text);
    assert.equal(data.kind,'node');
    return data;
  }
  return {visit,write,cookie,authorization,csrf,checks,calls,report};
}

test('动态代理要求显式配置，身份入口须与已发布的业务路径隔离', async()=>{
  for(const config of [undefined,{...dynamic,identityPath:'/profile'},{...dynamic,identityPath:'/news'},
    {...dynamic,pages:['/unknown']}]){
    await assert.rejects(async()=>{
      const app=await startSite({manifest,dynamic:config,proxySecret:key(),upstreamPort:9080});
      await app.close();
    });
  }
});

test('公开页面和 API 不传递凭据，会员接口只发送指定会话并由原站确认角色',async t=>{
  const {visit,cookie,checks,calls,report}=await fixture(t);
  const headers={cookie:'analytics=private-marker; '+cookie};
  assert.equal((await visit('/',headers)).text,'<p>欢迎</p>');
  assert.deepEqual(JSON.parse((await visit('/news')).text),{ok:true});
  assert.equal(checks.length,0);
  assert.equal(calls[0].headers.cookie,undefined);
  assert.equal((await visit('/profile',headers)).status,200);
  assert.equal(checks.length,1);
  assert.equal(checks[0].method,'GET');
  for(const req of [checks[0],calls[2]]){
    assert.equal(req.headers.cookie,cookie);
    assert.equal(req.headers.authorization,undefined);
    assert.equal(req.headers['x-revive-proxy'],undefined);
  }
  assert.deepEqual((await report()).counts,{...empty,passed:3});
});

test('前置或原始路由不匹配时，身份与业务服务均不收到请求',async t=>{
  const {visit,cookie,checks,calls,report}=await fixture(t);
  denied(await visit('/profile',{cookie,'x-revive-proxy':key()}));
  denied(await visit(dynamic.identityPath,{cookie}));
  denied(await visit('/profile?query=private-marker',{cookie}));
  denied(await visit('/profile',{cookie},'POST'));
  assert.deepEqual([checks.length,calls.length],[0,0]);
  assert.equal((await report()).counts.request,4);
});

test('权限精确匹配，访客自报角色、店主代替会员、两种凭据同时出现均不放行',async t=>{
  const {visit,cookie,authorization,calls,report}=await fixture(t);
  denied(await visit('/profile',{'x-role':'member'}));
  denied(await visit('/profile',{authorization}));
  denied(await visit('/profile',{cookie,authorization}));
  denied(await visit('/profile',{cookie:dynamic.cookieName+'='+key()}));
  assert.equal(calls.length,0);
  assert.equal((await report()).counts.request,4);
});

test('身份服务返回拒绝或异常时不交给业务，区分权限不足和身份故障',async t=>{
  const status=[401,403,500,200];
  const {visit,cookie,calls,report}=await fixture(t,{identity:res=>{
    const code=status.shift();
    if(code===200)return json(res,{role:'unknown'});
    res.writeHead(code).end('private-marker');
  }});
  for(let i=0;i<4;i++){
    const result=await visit('/profile',{cookie});
    assert.ok(i<2?result.status>=400&&result.status<500:result.status>=500);
    assert.ok(!result.text.includes('private-marker'));
  }
  assert.equal(calls.length,0);
  const {counts,latest}=await report();
  assert.deepEqual(counts,{...empty,request:2,failure:2});
  assert.deepEqual(latest.slice(0,2).map(r=>r.reason),['identity','identity']);
});

test('写入逐次验证 Bearer，原站得到相同方法和内容，身份服务收不到正文或 CSRF 凭据',async t=>{
  const {write,authorization,csrf,checks,calls,report}=await fixture(t);
  for(const method of writes){
    const reply=await write(method);
    assert.equal(reply.status,method==='DELETE'?204:200);
  }
  assert.deepEqual(calls.map(r=>r.method),writes);
  assert.equal(checks.length,writes.length);
  for(const req of [...checks,...calls]){
    assert.equal(req.headers.authorization,authorization);
    assert.equal(req.headers.cookie,undefined);
    assert.equal(req.headers['x-revive-proxy'],undefined);
    assert.equal(req.body,req.method==='GET'?'':payload);
    assert.equal(req.headers['x-csrf-token'],req.method==='GET'?undefined:csrf);
  }
  assert.deepEqual((await report()).counts,{...empty,passed:4});
});

test('来源、内容类型、JSON 对象与 64 KiB 限制均在业务写入前执行',async t=>{
  const {write,calls,report}=await fixture(t);
  denied(await write('POST',{origin:'https://other.example.test'}));
  denied(await write('POST',{'content-type':'text/plain'}));
  denied(await write('POST',{},'[]'));
  denied(await write('POST',{},'{"value":'));
  denied(await write('POST',{},JSON.stringify({value:'x'.repeat(65536)})));
  assert.equal(calls.length,0);
  assert.equal((await report()).counts.request,5);
});

test('接口类型错误和无效 JSON 不交付，源站业务拒绝单独计数，报告只列清单信息',async t=>{
  let index=0;
  const {visit,report}=await fixture(t,{handle:res=>{
    res.setHeader('Set-Cookie','note=private-marker');
    if(++index===1)return res.writeHead(200,{'Content-Type':'text/html'}).end('private-marker');
    if(index===2)return res.writeHead(200,{'Content-Type':'application/json'}).end('{"private-marker":');
    res.writeHead(403).end('private-marker');
  }});
  for(const status of [502,502,403]){
    const reply=await visit('/news');
    assert.equal(reply.status,status);
    assert.ok(!reply.text.includes('private-marker'));
    assert.equal(reply.headers['set-cookie'],undefined);
  }
  const {counts,latest}=await report();
  assert.deepEqual(counts,{...empty,integrity:2,business:1});
  assert.deepEqual(latest.map(r=>r.reason),['rejected','response','response']);
  assert.ok(latest.every(r=>r.method==='GET'&&r.path==='/news'));
});

test('写入送达后连接中断或返回服务故障均不重放，提示核对写入结果',async t=>{
  const {write,calls,report}=await fixture(t,{handle:(res,entry)=>{
    if(entry.method==='POST')return res.destroy();
    res.writeHead(503).end('private-marker');
  }});
  for(const method of ['POST','PATCH'])assert.ok((await write(method)).status>=500);
  assert.deepEqual(calls.map(r=>r.method),['POST','PATCH']);
  const {counts,latest}=await report();
  assert.deepEqual(counts,{...empty,failure:2});
  assert.deepEqual(latest.map(r=>[r.method,r.reason]),[['PATCH','uncertain'],['POST','uncertain']]);
});

test('预检只访问公开读取入口，跳过身份、会员数据与所有写入', async t=>{
  const seen=[];
  const origin=createServer((req,res)=>{
    seen.push([req.method,req.url]);
    if(req.url==='/')return res.writeHead(200,{'content-type':'text/html'}).end('<p>公开页面</p>');
    json(res,{ok:true});
  });
  origin.listen(0,host);
  await once(origin,'listening');
  t.after(()=>new Promise(resolve=>origin.close(resolve)));
  const {port}=origin.address();
  assert.deepEqual(await preflight(manifest,port,dynamic),{checked:2,failures:[]});
  const restricted={...manifest,routes:manifest.routes.filter(r=>r.access!=='public')};
  assert.deepEqual(await preflight(restricted,port,{...dynamic,pages:[]}),{checked:0,failures:[]});
  assert.deepEqual(seen,[['GET','/'],['GET','/news']]);
});

const binding={method:'POST',path:'/news',input:{title:'string'},output:{ok:'boolean'}};
test('字段检查拒绝未声明、重复、类型错误或不可用的规则，不接受额外的运行选项',()=>{
  const input={manifest,dynamic:{...dynamic,contracts:[binding]}};
  assert.deepEqual(dynamicPlan(input).dynamic.contracts,[binding]);
  assert.throws(()=>dynamicPlan({...input,port:8000}));
  for(const contracts of [[binding,binding],[{...binding,method:'GET'}],[{...binding,path:'/missing'}],
    [{...binding,input:{}}],[{...binding,output:{ok:'unknown'}}],[{...binding,other:true}],
    [{method:'GET',path:'/',output:{title:'string'}}]]){
    assert.throws(()=>dynamicPlan({manifest,dynamic:{...dynamic,contracts}}));
  }
});

test('输入字段按方法生效，额外字段、同名键与嵌套值不送达，正常文本原样送达',async t=>{
  const {write,checks,calls,report}=await fixture(t,{config:{...dynamic,contracts:[binding]}});
  const valid=JSON.stringify({title:'示例 "quoted": test\\path'});
  for(const body of ['{"title":"a","role":"member"}','{"title":"a","title":"b"}',
    '{"title":{"data":"a"}}','{"title":false}']){
    assert.equal((await write('POST',{},body)).status,422);
  }
  assert.equal(checks.length,0);
  assert.equal((await write('POST',{'idempotency-key':'fixed-demo-id'},valid)).status,200);
  assert.equal(calls[0].headers['idempotency-key'],'fixed-demo-id');
  assert.equal(checks[0].headers['idempotency-key'],undefined);
  assert.equal(calls[0].body,valid);
  assert.equal((await write('PATCH',{},'{"active":true}')).status,200);
  assert.equal(calls.length,2);
  assert.deepEqual((await report()).counts,{...empty,passed:2,request:4});
});

test('只在返回字段符合清单后交付，写入后的异常返回提示待核对，不重发',async t=>{
  const config={...dynamic,contracts:[binding,{method:'GET',path:'/news',output:{ok:'boolean'}}]};
  let n=0;
  const {visit,write,report,calls}=await fixture(t,{config,handle:res=>{
    if(++n===1)return json(res,{ok:true,internal:'private-marker'});
    if(n===2)return json(res,{ok:'true'});
    if(n===3)return res.writeHead(204).end();
    json(res,{ok:true});
  }});
  const first=await visit('/news');
  assert.equal(first.status,502);
  assert.ok(!first.text.includes('private-marker'));
  for(let i=0;i<2;i++){
    const rejected=await write();
    assert.equal(rejected.status,502);
    assert.match(rejected.text,/核对/);
  }
  assert.equal((await visit('/news')).status,200);
  assert.equal(calls.length,4);
  const {counts,uncertain,latest}=await report();
  assert.equal(uncertain,2);
  assert.deepEqual(counts,{...empty,integrity:3,passed:1});
  assert.ok(latest.every(item=>item.reason==='fields'&&!('verifiedLater' in item)));
});

test('前一百条以外的待核对提交仍计入时段汇总，后续请求通过不替代写入确认',()=>{
  const log=records('node');
  log.add('failure','uncertain',502,'/news','POST');
  log.add('integrity','response',502,'/news','PUT');
  log.add('passed',null,200,'/news','GET');
  for(let i=0;i<100;i++)log.add('business','rejected',409,'/news','GET');
  const snapshot=log.read(6);
  assert.equal(snapshot.uncertain,2);
  assert.equal(snapshot.latest.length,100);
  assert.ok(snapshot.latest.every(r=>r.kind==='business'));
});
