import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer,request} from 'node:http';
import {buffer} from 'node:stream/consumers';
import {startSite} from './site/server.mjs';

const loopback='127.0.0.1';
const key=()=>randomBytes(32).toString('base64url');
const sample=name=>readFileSync(new URL('./onboarding/sites/samples/'+name,import.meta.url));
const manifest=JSON.parse(sample('pages.json'));
const domain=new URL(manifest.site.origin).host;
const home=sample('public/index.html'),css=sample('public/assets/site.css');
const api='/api/revive/site?hours=';

async function call(port,path,headers={},method='GET'){
  const req=request({host:loopback,port,path,headers,method,agent:false,signal:AbortSignal.timeout(5000)});
  const reply=once(req,'response');
  req.end();
  const [res]=await reply;
  return {status:res.statusCode,headers:res.headers,body:await buffer(res)};
}

async function fixture(t,respond){
  const seen=[];
  const upstream=createServer((req,res)=>{
    seen.push({method:req.method,path:req.url,headers:req.headers});
    if(respond)return respond(req,res);
    res.end(req.url==='/'?home:css);
  });
  upstream.listen(0,loopback);
  await once(upstream,'listening');
  t.after(()=>new Promise(resolve=>{
    upstream.close(resolve);
    upstream.closeAllConnections();
  }));
  const upstreamPort=upstream.address().port,proxySecret=key();
  const app=await startSite({manifest,upstreamPort,proxySecret,timeoutMs:500});
  let closed=false;
  async function close(){
    if(!closed)await app.close();
    closed=true;
  }
  t.after(close);
  const front={host:domain,'x-revive-proxy':proxySecret,'x-forwarded-proto':'https','x-real-ip':'192.0.2.17'};
  const visit=(path='/',extra={},method)=>call(app.port,path,{...front,...extra},method);
  const owner={authorization:'Bearer '+app.accessCode};
  async function report(hours=24){
    const res=await call(app.consolePort,api+hours,owner);
    assert.equal(res.status,200);
    const text=res.body.toString();
    for(const token of [app.accessCode,proxySecret,front['x-real-ip'],'private-marker']){
      assert.ok(!text.includes(token),'统计中不应出现凭据、客户端地址或未声明内容');
    }
    return JSON.parse(text);
  }
  return {app,upstreamPort,owner,proxySecret,seen,visit,report,close};
}

test('站点代理只接受规范静态清单、有效上游端口与独立前置密钥',async()=>{
  const options={manifest,upstreamPort:8910,proxySecret:key()};
  for(const invalid of [
    {manifest:JSON.parse(sample('node.json'))},
    {manifest:{...manifest,version:2}},
    {manifest:{...manifest,routes:[]}},
    {upstreamPort:0},{upstreamPort:65536},{upstreamPort:'pipe'},{proxySecret:'short'}
  ]){
    await assert.rejects(async()=>{
      const app=await startSite({...options,...invalid});
      await app.close();
    });
  }
});

test('批准的页面和资源按字节交付，不向源站传递访客身份，撤回代理不停止源站',async t=>{
  const {visit,seen,report,upstreamPort,close}=await fixture(t);
  for(const [path,expected] of [['/',home],['/assets/site.css',css]]){
    const result=await visit(path,{cookie:'session=private-marker',authorization:'Bearer private-marker',
      'x-forwarded-for':'192.0.2.18','x-private':'private-marker'});
    assert.equal(result.status,200);
    assert.deepEqual(result.body,expected);
  }
  assert.deepEqual(seen.map(r=>[r.method,r.path]),[['GET','/'],['GET','/assets/site.css']]);
  for(const {headers} of seen){
    for(const name of ['authorization','cookie','x-forwarded-for','x-real-ip','x-private','x-revive-proxy']){
      assert.ok(!Object.hasOwn(headers,name),name);
    }
  }
  const data=await report(6);
  assert.deepEqual(data.site,manifest.site);
  assert.equal(data.hours,6);
  assert.equal(data.routes,manifest.routes.length);
  assert.equal(data.mode,'local');
  assert.deepEqual(data.counts,{passed:2,request:0,integrity:0,limited:0,failure:0});
  assert.deepEqual(data.latest,[]);
  await close();
  assert.deepEqual((await call(upstreamPort,'/',{host:domain})).body,home);
});

test('未信任的入口、未批准的路径、参数和写入均在源站前拒绝，记录只保留清单路径',async t=>{
  const {visit,seen,report}=await fixture(t);
  const cases=[
    ['/',{host:'other.example.test'}],['/',{'x-revive-proxy':key()}],
    ['/',{'x-forwarded-proto':'http'}],['/',{'x-real-ip':'unknown'}],
    ['/private-marker'],['/?q=private-marker'],['/assets/site.css',{},'POST']
  ];
  for(const args of cases){
    const result=await visit(...args);
    assert.ok(result.status>=400&&result.status<500);
  }
  assert.equal(seen.length,0);
  const {counts,latest}=await report();
  assert.equal(counts.request,cases.length);
  assert.equal(latest.length,cases.length);
  assert.ok(latest.every((e,i)=>e.kind==='request'&&(i===0||e.id<latest[i-1].id)&&
    (e.path===null||manifest.routes.some(r=>r.path===e.path))));
});

test('完整响应同长度改写和字节超限都拦截，不能泄漏首块、响应头或旧内容',async t=>{
  const modified=Buffer.from(home);
  modified.write('private-marker');
  const {visit,report,seen}=await fixture(t,(req,res)=>{
    res.setHeader('Set-Cookie','leak=private-marker');
    res.write(modified.subarray(0,20));
    res.end(req.url==='/'?modified.subarray(20):modified);
  });
  for(const path of ['/','/assets/site.css']){
    const result=await visit(path);
    assert.equal(result.status,502);
    assert.ok(!result.body.includes('private-marker'));
    assert.equal(result.headers['set-cookie'],undefined);
  }
  assert.equal(seen.length,2);
  const {counts,latest}=await report();
  assert.equal(counts.integrity,2);
  assert.equal(counts.failure,0);
  assert.deepEqual(latest.map(e=>[e.path,e.kind,e.reason]),[
    ['/assets/site.css','integrity','changed'],['/','integrity','changed']
  ]);
});

test('源站跳转、服务错误与超时只计故障，代理不跟随、不重试',async t=>{
  const {visit,seen,report}=await fixture(t,(req,res)=>{
    if(req.url==='/')res.writeHead(302,{location:'/private-marker'}).end();
    else if(req.url==='/about.html')res.writeHead(503).end('private-marker');
    // The stylesheet deliberately has no reply.
  });
  for(const path of ['/','/about.html','/assets/site.css']){
    const result=await visit(path);
    assert.ok(result.status>=500);
    assert.equal(result.headers.location,undefined);
    assert.ok(!result.body.includes('private-marker'));
  }
  assert.deepEqual(seen.map(r=>r.path),['/','/about.html','/assets/site.css']);
  const {counts,latest}=await report();
  assert.deepEqual(counts,{passed:0,request:0,integrity:0,limited:0,failure:3});
  assert.deepEqual(latest.map(e=>e.reason),['timeout','upstream','upstream']);
});

test('控制台仅独立端口可用，前置密钥、错误主机和匿名访问都读不到店主记录',async t=>{
  const {app,owner,proxySecret,visit,seen,report}=await fixture(t);
  const read=headers=>call(app.consolePort,api+24,headers);
  const shell=await call(app.consolePort,'/revive');
  assert.equal(shell.status,200);
  assert.ok(!shell.body.includes(app.accessCode)&&!shell.body.includes(proxySecret));
  assert.equal((await read({})).status,401);
  assert.equal((await read({authorization:'Bearer '+proxySecret})).status,401);
  assert.equal((await read({...owner,origin:'https://other.example.test'})).status,403);
  assert.equal((await read({...owner,'sec-fetch-site':'cross-site'})).status,403);
  assert.ok((await read({...owner,host:'other.example.test'})).status>=400);
  assert.ok((await call(app.consolePort,api+12,owner)).status>=400);
  assert.equal((await report()).latest.length,0);
  for(const path of ['/revive',api+24])assert.ok((await visit(path,owner)).status>=400);
  assert.equal(seen.length,0);
});

test('连续异常触发限流时，批准的正常文件仍可读取，拦截和限流分别统计',async t=>{
  const {visit,seen,report}=await fixture(t);
  for(let i=0;i<5;i++)assert.equal((await visit('/unlisted')).status,404);
  const delayed=await visit('/unlisted');
  assert.equal(delayed.status,429);
  assert.ok(Number(delayed.headers['retry-after'])>0);
  assert.equal((await visit('/')).status,200);
  assert.equal(seen.length,1);
  const {counts,latest}=await report();
  assert.deepEqual(counts,{passed:1,request:5,integrity:0,limited:1,failure:0});
  assert.equal(latest[0].reason,'rate');
});

test('请求分片、截断或压缩的响应不交付，源站传输异常不算文件变化',async t=>{
  const {visit,seen,report}=await fixture(t,(req,res)=>{
    if(req.url==='/')return res.writeHead(200,{'content-encoding':'gzip'}).end(home);
    res.writeHead(200,{'content-length':css.length});
    res.write(css.subarray(0,8),()=>res.destroy());
  });
  assert.equal((await visit('/',{range:'bytes=0-7'})).status,400);
  for(const path of ['/','/assets/site.css']){
    const result=await visit(path);
    assert.equal(result.status,502);
    assert.equal(result.headers['content-encoding'],undefined);
    assert.ok(!result.body.includes(css.subarray(0,8)));
  }
  assert.equal(seen.length,2);
  assert.deepEqual((await report()).counts,{passed:0,request:1,integrity:0,limited:0,failure:2});
});
