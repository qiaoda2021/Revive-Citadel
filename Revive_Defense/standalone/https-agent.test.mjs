// Only HTTP on loopback. These tests simulate a trusted TLS terminator's
// headers. No DNS, certificates, browser cookie jar or TLS handshake.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {workspace} from '../../Citadel_Workbench/live/server.mjs';
import {startAgent} from './agent.mjs';

const host='127.0.0.1',domain='shop.example.test',origin='https://'+domain;
const key=()=>randomBytes(32).toString('base64url');
const options={origin,proxySecret:key()};
const fixedIPv4='192.0.2.20';
const ipv4Options={origin:'https://'+fixedIPv4,fixedIPv4,proxySecret:key()};
const pair={secret:key(),cookieName:'__Host-revive',available:()=>true};
const sessionCookie=/^__Host-revive=[\w-]{43}; Path=\/; SameSite=Strict; HttpOnly; Max-Age=28800; Secure$/;

function call(port,path,{data,headers={},method=data?'POST':'GET'}={},profile=options){
  const body=data&&JSON.stringify(data);
  const {origin,proxySecret}=profile;
  const trusted={host:new URL(origin).host,'x-forwarded-proto':'https','x-real-ip':'192.0.2.10',
    'x-revive-proxy':proxySecret};
  const fields={...trusted,...(data&&{origin,'content-type':'application/json','content-length':Buffer.byteLength(body)}),...headers};
  for(const name of Object.keys(fields))if(fields[name]===undefined)delete fields[name];
  return new Promise((resolve,reject)=>{
    const out=request({host,port,method,path,headers:fields,agent:false,signal:AbortSignal.timeout(10000)},res=>{
      let text='';
      res.setEncoding('utf8');
      res.on('data',part=>{text+=part});
      res.once('error',reject);
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text,json:()=>JSON.parse(text)}));
    });
    out.once('error',reject);
    out.end(body);
  });
}

async function listen(t,server){
  server.listen(0,host);
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  return server.address().port;
}
async function mock(t,handler,profile=options){
  const port=await listen(t,createServer(handler));
  const agent=await startAgent({...pair,port},profile);
  t.after(agent.close);
  const send=(path,init)=>call(Number(new URL(agent.url).port),path,init,profile);
  return {send,snapshot:agent.policy.snapshot};
}

test('代理模式显式启用，域名、前置密钥和店铺配对缺一不可',async()=>{
  const store={...pair,port:1};
  for(const invalid of ['',null,'http://'+domain,origin+'/',origin+':443',origin+'/path',
    'https://*.example.test','https://127.0.0.1','https://user@'+domain,'https://localhost']){
    await assert.rejects(startAgent(store,{...options,origin:invalid}),/HTTPS domain/);
  }
  for(const proxySecret of [undefined,'',pair.secret]){
    await assert.rejects(startAgent(store,{origin,proxySecret}),/proxy secret/);
  }
  await assert.rejects(startAgent(store),/pairing/);
  await assert.rejects(startAgent({...store,cookieName:'revive_lab_0123456789abcdef'},options),/pairing/);
  await assert.rejects(startAgent(store,{...options,port:'pipe'}),/port/);
});

test('固定 IPv4 默认关闭，仅接受单个规范地址和完全匹配的 HTTPS 来源',async()=>{
  const store={...pair,port:1};
  await assert.rejects(startAgent(store,{...options,origin:ipv4Options.origin}),/HTTPS domain/);
  await assert.rejects(startAgent(store,{fixedIPv4}),/IPv4/);
  for(const invalid of [true,null,[fixedIPv4],'','192.0.2.*','192.0.2.0/24','192.0.2.20-21',
    '192.0.2.020','192.0.2.256','192.0.532','0xc0000214','3221226004','192.0.2.20.',
    '0.0.0.0','127.0.0.1','127.1.2.3','224.0.0.1','255.255.255.255','[::1]',domain]){
    await assert.rejects(startAgent(store,{...ipv4Options,fixedIPv4:invalid,origin:'https://'+invalid}),/IPv4/);
  }
  for(const mismatch of [origin,'http://'+fixedIPv4,'https://192.0.2.21','https://user@'+fixedIPv4,
    ipv4Options.origin+'/',ipv4Options.origin+':443',ipv4Options.origin+':8443',ipv4Options.origin+'?v=1']){
    await assert.rejects(startAgent(store,{...ipv4Options,origin:mismatch}),/IPv4/);
  }
  for(const proxySecret of [undefined,pair.secret]){
    await assert.rejects(startAgent(store,{...ipv4Options,proxySecret}),/proxy secret/);
  }
});

test('IPv4 入口拒绝不匹配的地址与代理凭据，仅向已配对回环店铺转发',async t=>{
  const hits=[];
  const {send}=await mock(t,(req,res)=>{
    hits.push({peer:req.socket.remoteAddress,headers:req.headers});
    res.writeHead(200,{'Content-Type':'application/json'}).end('{}');
  },ipv4Options);
  const post=headers=>send('/api/revive/order',{data:{id:1,version:1},headers});
  for(const extra of [{host:'192.0.2.21'},{host:fixedIPv4+':443'},{'x-revive-proxy':pair.secret},
    {'x-forwarded-proto':'http'},{'x-real-ip':undefined},{origin:'https://192.0.2.21'},
    {origin:'http://'+fixedIPv4},{origin:undefined},{origin}]){
    assert.equal((await post(extra)).status,403);
  }
  assert.equal(hits.length,0);
  assert.equal((await post({'x-forwarded-host':'192.0.2.21'})).status,200);
  assert.equal(hits.length,1);
  assert.equal(hits[0].peer,host);
  assert.equal(hits[0].headers.host,fixedIPv4);
  assert.equal(hits[0].headers.origin,ipv4Options.origin);
  assert.equal(hits[0].headers['x-revive-link'],pair.secret);
  assert.equal(hits[0].headers['x-revive-proxy'],undefined);
  assert.equal(hits[0].headers['x-forwarded-host'],undefined);
});

test('仅接收受信回环请求，来源和路由异常在访问店铺前拒绝',async t=>{
  const hits=[];
  const {send,snapshot}=await mock(t,(req,res)=>{
    hits.push({headers:req.headers,path:req.url});
    res.writeHead(200,{'Content-Type':'application/json'}).end('{}');
  });
  for(const headers of [
    {'x-revive-proxy':undefined},{'x-revive-proxy':pair.secret},
    {'x-forwarded-proto':'http'},{'x-real-ip':'bad'},{host:'other.example.test'}
  ])assert.equal((await send('/revive',{headers})).status,403);
  for(const bad of [undefined,'null','http://'+domain,'https://other.example.test']){
    const response=await send('/api/revive/order',{data:{},headers:{origin:bad}});
    assert.equal(response.status,403);
  }
  assert.equal((await send('/api/revive/state',{headers:{'sec-fetch-site':'cross-site','x-real-ip':'192.0.2.11'}})).status,403);
  assert.equal((await send('/api/revive/shop',{headers:{origin:'https://other.example.test','x-real-ip':'192.0.2.11'}})).status,403);
  assert.equal((await send('/api/revive/order',{data:{},headers:{'sec-fetch-site':'cross-site','x-real-ip':'192.0.2.11'}})).status,403);
  assert.equal((await send('/api/revive/order',{data:{},headers:{'content-type':['application/json','text/plain'],'x-real-ip':'192.0.2.11'}})).status,415);
  for(const path of ['/control','/api/revive/shop?url=other','https://other.example.test/revive']){
    assert.ok([400,404].includes((await send(path,{headers:{'x-real-ip':'192.0.2.12'}})).status));
  }
  assert.equal(hits.length,0);
  assert.equal(snapshot().totals.blocked,16);
  const headers={forwarded:'host=other.example.test','x-forwarded-host':'other.example.test',
    'x-forwarded-for':'192.0.2.99','x-revive-link':'fake','x-revive-role':'owner',
    authorization:'fake',cookie:'revive_local='+key()+'; other=private','x-real-ip':'2001:db8::1'};
  assert.equal((await send('/api/revive/order',{data:{id:1,version:1},headers})).status,200);
  assert.equal(hits.length,1);
  const upstream=hits[0].headers;
  assert.equal(hits[0].path,'/api/revive/order');
  assert.equal(upstream.host,domain);
  assert.equal(upstream.origin,origin);
  assert.equal(upstream['x-forwarded-proto'],'https');
  assert.equal(upstream['x-real-ip'],'2001:db8::1');
  assert.equal(upstream['x-revive-link'],pair.secret);
  for(const name of ['x-revive-proxy','cookie','authorization','x-revive-role','x-forwarded-host','x-forwarded-for','forwarded'])
    assert.equal(upstream[name],undefined);
});

for(const profile of [options,ipv4Options])test((profile.fixedIPv4?'固定 IPv4':'域名')+
  ' · 分进程使用店铺服务端会话，店主与顾客权限隔离，订单只写一次且注销立即失效',async t=>{
  const {origin}=profile;
  const {server,auth}=workspace({origin,filename:':memory:',ai:{},interval:0});
  const [serve]=server.listeners('request');
  let writes=0;
  server.off('request',serve);
  server.on('request',(req,res)=>{
    if(req.headers['x-revive-link']!==pair.secret)return res.writeHead(403).end();
    delete req.headers['x-revive-link'];
    if(req.url==='/api/revive/order')writes++;
    serve(req,res).catch(()=>res.destroy());
  });
  const port=await listen(t,server);
  assert.equal((await call(port,'/api/revive/session',{headers:{'x-revive-proxy':undefined}},profile)).status,403);
  const child=fork(new URL('./agent-process.mjs',import.meta.url),[],{
    execArgv:[],stdio:['ignore','ignore','ignore','ipc'],
    env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}
  });
  const exited=once(child,'exit');
  t.after(async()=>{if(child.connected)child.disconnect();await exited});
  const ready=once(child,'message',{signal:AbortSignal.timeout(10000)});
  child.send({pair:{port,secret:pair.secret,cookieName:pair.cookieName},options:profile});
  const [{url}]=await ready;
  const agentPort=Number(new URL(url).port);
  assert.equal(new URL(url).hostname,host);
  assert.notEqual(child.pid,process.pid);
  const api=async(action,status=200,cookie='',data,headers={})=>{
    const result=await call(agentPort,'/api/revive/'+action,{data,headers:{cookie,...headers}},profile);
    assert.equal(result.status,status,action);
    return result;
  };
  const guest=await api('session');
  assert.equal(guest.headers['x-revive-defense'],'1');
  assert.equal(guest.headers['x-revive-view'],undefined);
  assert.deepEqual(guest.json(),{user:null,setup:true,ai:false,online:true});
  const account={name:'虚构测试店主',password:randomUUID()};
  const setup=await api('setup',200,'',{...account,key:auth.setupKey});
  const register=await api('register',200,'',{name:'虚构测试顾客',password:randomUUID(),role:'owner'});
  assert.equal(register.json().user.role,'member');
  function takeCookie(response){
    const values=response.headers['set-cookie'];
    assert.equal(values.length,1);
    assert.match(values[0],sessionCookie);
    return values[0].split(';')[0];
  }
  const owner=takeCookie(setup),member=takeCookie(register);
  const view=(await api('session',200,owner)).headers['x-revive-view'];
  assert.match(view,/^[0-9a-f]{32}$/);
  assert.equal((await api('session',200,owner)).headers['x-revive-view'],view);
  assert.equal((await api('session',200,member)).headers['x-revive-view'],undefined);
  const claims={'x-revive-user':String(setup.json().user.id),'x-revive-role':'owner','x-real-ip':'192.0.2.30'};
  await api('defense',401,'',null,claims);
  await api('defense',401,owner+'; '+member);
  await api('defense',403,member,null,claims);
  await api('state',403,member);
  await api('state',200,owner);
  const product={name:'样本围巾',cents:12900,stock:3,active:true};
  await api('product',403,member,product);
  await api('product',401,member,product,claims);
  await api('product',200,owner,product);
  const [{id,version}]=(await api('shop',200,member)).json().products;
  assert.equal((await api('defense',200,owner)).json().total,0);
  await api('order',403,member,{id,version},{origin:'https://other.example.test'});
  assert.equal(writes,0);
  await api('order',200,member,{id,version},{'x-revive-user':String(register.json().user.id)});
  assert.equal(writes,1);
  const mine=(await api('shop',200,member)).json();
  assert.equal(mine.orders.length,1);
  assert.equal(mine.orders[0].uid,register.json().user.id);
  assert.equal(mine.products[0].stock,2);
  assert.equal((await api('shop')).json().orders.length,0);
  assert.equal((await api('shop?view=overview',200,owner)).json().customers.length,1);
  const logout=await api('logout',200,owner,{});
  assert.deepEqual(logout.headers['set-cookie'],['__Host-revive=; Path=/; SameSite=Strict; HttpOnly; Max-Age=0; Secure']);
  assert.equal((await api('session',200,owner)).json().user,null);
  await api('defense',401,owner);
  const fresh=takeCookie(await api('login',200,'',account));
  assert.notEqual(fresh,owner);
  const nextView=(await api('session',200,fresh)).headers['x-revive-view'];
  assert.match(nextView,/^[0-9a-f]{32}$/);
  assert.notEqual(nextView,view);
  const history=(await api('defense?hours=6',200,fresh)).json();
  assert.equal(history.total,1);
  assert.equal(history.latest[0].kind,'request');
  assert.doesNotMatch(JSON.stringify(history),/虚构|__Host|192\.0\.2|example\.test/);
});

for(const profile of [options,ipv4Options])test((profile.fixedIPv4?'固定 IPv4':'域名')+
  ' · 拒绝不安全的店铺 Cookie，写入断开不重试，故障不计拦截',async t=>{
  const unsafe='__Host-revive='+key()+'; Path=/; SameSite=Strict; HttpOnly; Max-Age=28800';
  let cookies,writes=0;
  const {send,snapshot}=await mock(t,(req,res)=>{
    if(req.url==='/api/revive/order'){writes++;req.socket.destroy();return}
    res.setHeader('Content-Type','application/json');
    if(cookies)res.setHeader('Set-Cookie',cookies);
    res.end('private');
  },profile);
  for(cookies of [undefined,unsafe,unsafe+'; Secure; Domain=example.test',[unsafe+'; Secure',unsafe+'; Secure']]){
    const result=await send('/api/revive/login',{data:{}});
    assert.equal(result.status,503);
    assert.equal(result.headers['set-cookie'],undefined);
    assert.doesNotMatch(result.text,/private/);
  }
  assert.equal((await send('/api/revive/order',{data:{id:1,version:1}})).status,503);
  assert.equal(writes,1);
  assert.equal(snapshot().totals.blocked,0);
});

test('代理仅传递店主会话的规定格式视图标记，不转发其他响应头',async t=>{
  const {send}=await mock(t,(req,res)=>{
    res.setHeader('Content-Type','application/json');
    res.setHeader('X-Revive-View','not-a-view-tag');
    res.setHeader('X-Private','private');
    res.end(JSON.stringify({user:{id:1,name:'虚构店主',role:'owner'},setup:false,ai:false,online:true}));
  });
  const result=await send('/api/revive/session');
  assert.equal(result.status,200);
  assert.equal(result.headers['x-revive-view'],undefined);
  assert.equal(result.headers['x-private'],undefined);
  assert.deepEqual(Object.keys(result.json()).sort(),['ai','online','setup','user']);
});

test('商城 GET 和 HEAD 均复核响应，身份或店铺故障与出站拦截分开计数',async t=>{
  let broken=false,offline=false;
  const {send,snapshot}=await mock(t,(req,res)=>{
    if(offline){res.writeHead(503).end('private');return}
    res.setHeader('Content-Type','application/json');
    res.setHeader('X-Private','private');
    if(req.url==='/api/revive/session'){
      const user={id:2,name:'虚构顾客',role:broken?'unknown':'member'};
      res.end(JSON.stringify({user,setup:false,ai:false,online:true}));
      return;
    }
    res.end(JSON.stringify({products:[],orders:[],customers:[{id:3,name:'虚构他人'}],favorites:[]}));
  });
  const headers={cookie:'__Host-revive='+key()};
  for(const method of ['GET','HEAD']){
    const result=await send('/api/revive/shop',{method,headers});
    assert.equal(result.status,502);
    assert.equal(result.headers['x-private'],undefined);
    assert.doesNotMatch(result.text,/虚构|customers/);
  }
  broken=true;
  for(const path of ['shop','defense','session']){
    const reply=await send('/api/revive/'+path,{headers});
    assert.equal(reply.status,503);
    assert.doesNotMatch(reply.text,/虚构|customers|latest/);
  }
  offline=true;
  for(const path of ['shop','defense','session','state']){
    const reply=await send('/api/revive/'+path,{headers});
    assert.equal(reply.status,503);
    assert.doesNotMatch(reply.text,/private/);
  }
  assert.equal(snapshot().totals.blocked,2);
  assert.equal(snapshot().events.filter(e=>e.kind==='egress').length,2);
});
