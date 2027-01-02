import {isIP} from 'node:net';
import {isUtf8} from 'node:buffer';
import {createPolicy} from './policy.mjs';
import {inspectShop,validOperationId} from './egress.mjs';
import {createHistory} from './history.mjs';

// A failed connection or unavailable session service is not an egress veto.
export class UpstreamUnavailable extends Error {}

const routes=new Map();
for(const path of ['/','/favicon.ico','/revive','/revive/','/revive.html','/revive/app.js','/revive/app.css']){
  routes.set(path,{action:'asset',method:'GET',group:'asset'});
}
for(const [method,group,actions] of [
  ['GET','read',['session','shop']],
  ['GET','dashboard',['state','ai-settings','defense']],
  ['GET','review',['report']],
  ['POST','account',['login','setup','register']],
  ['POST','write',['logout','favorite','order','return','product','decision']],
  ['POST','review',['policy','check','patrol','review-returns']]
]){
  for(const action of actions)routes.set('/api/revive/'+action,{action,method,group});
}
const installed=new WeakSet();
// Only the paired store can identify a session. Authorize sensitive actions
// before forwarding them, in addition to the store's checks on every call.
const ownerActions=new Set(['state','report','ai-settings','product','decision',
  'policy','check','patrol','review-returns']);
function ownerDenial(user,claim){
  if(user==null)return 401;
  if(!Number.isSafeInteger(user.id)||user.id<=0||!['owner','member'].includes(user.role))return 503;
  if(claim!==undefined&&claim!==String(user.id))return 401;
  return user.role==='owner'?0:403;
}
const safeHeaders={
  'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};

// Match live/server.mjs. Only a loopback proxy configured to overwrite
// X-Real-IP and X-Forwarded-Proto may supply the online client address.
function clientAddress(req,port,origin){
  const {host,'x-real-ip':ip,'x-forwarded-proto':proto}=req.headers;
  const peer=req.socket.remoteAddress;
  const fields=req.headersDistinct;
  if(fields.host?.length!==1||fields.host[0]!==host)return;
  if(!origin)return ['127.0.0.1:'+port,'localhost:'+port].includes(host)?peer:undefined;
  if(fields['x-real-ip']?.length>1||fields['x-forwarded-proto']?.length>1||
     fields['x-revive-proxy']?.length>1)return;
  if(peer!=='127.0.0.1'||'https://'+host!==origin||proto!=='https')return;
  const family=isIP(ip);
  if(!family||ip.includes('%'))return;
  // Equivalent IPv6 spellings should consume the same quota.
  return family===6?new URL('http://['+ip+']').hostname:ip;
}

// Check the original field counts as well as the values visible to the app.
// Node may combine repeated fields, or discard all but the first value.
const single=['origin','sec-fetch-site','x-revive-user','authorization','cookie'];
function consistent(req,origin){
  if(single.some(name=>req.headersDistinct[name]?.length>1))return false;
  const {origin:source,'sec-fetch-site':site,'x-revive-user':user}=req.headers;
  if(source!==undefined&&source!==(origin||'http://'+req.headers.host))return false;
  if(site!==undefined&&site!=='same-origin'&&site!=='none')return false;
  if(user!==undefined&&(!/^(0|[1-9]\d{0,15})$/.test(user)||!Number.isSafeInteger(Number(user))))return false;
  return true;
}

function ambiguousSession(cookie,online){
  if(!cookie)return false;
  const sessions=new Set();
  for(const field of cookie.split(/;\s*/)){
    const name=field.split('=',1)[0];
    if(online?name!=='__Host-revive':!/^revive_(?:local|ready|lab_[0-9a-f]{16})$/.test(name))continue;
    if(sessions.has(name))return true;
    sessions.add(name);
  }
  return false;
}

function classify(req,origin,review=false){
  const deny=status=>({group:'invalid',status});
  if(req.url.length>1024)return deny(414);
  const split=req.url.indexOf('?');
  const path=split<0?req.url:req.url.slice(0,split);
  const query=split<0?'':req.url.slice(split+1);
  const route=review&&path==='/api/revive/defense-review'
    ? {action:'defense-review',method:'POST',group:'review'}
    : path==='/api/revive/ai-settings'&&req.method==='POST'
    ? {action:'ai-settings',method:'POST',group:'review'} : routes.get(path);
  if(!route)return deny(404);
  if(route.method!==req.method&&!(route.method==='GET'&&req.method==='HEAD'))return deny(405);
  if(split>=0){
    const accepted=route.action==='asset'?/^(lang=(en|zh)|v=[\w.-]{1,64})$/.test(query):
      route.action==='shop'?query==='view=overview':
      ['state','report','defense'].includes(route.action)&&/^hours=(6|24)$/.test(query);
    if(!accepted)return deny(400);
  }
  if(route.action!=='asset'&&!consistent(req,origin))return deny(403);
  if(req.headers.upgrade!==undefined||req.headers.trailer!==undefined||
     req.headers['x-http-method-override']!==undefined||req.headers['x-method-override']!==undefined)return deny(400);
  if(req.headers.expect!==undefined)return deny(417);
  if(req.headers['transfer-encoding']!==undefined)return deny(411);
  if(req.headers['content-encoding']!==undefined)return deny(415);
  const length=req.headers['content-length'];
  if(route.method==='GET'){
    if(length!==undefined&&length!=='0')return deny(400);
  }else{
    if(req.headers.origin!==(origin||'http://'+req.headers.host))return deny(403);
    if(req.headersDistinct['content-type']?.length>1||
       !/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return deny(415);
    if(!length || !/^[1-9]\d*$/.test(length))return deny(411);
    const cap=route.action==='defense-review'?256:route.action==='check'?100000:route.group==='account'?4096:8192;
    if(Number(length)>cap)return deny(413);
  }
  return route;
}

// Only the paired storefront's three customer writes have this contract.
// Ownership, price, stock and the outcome of a return belong to the store.
const customerWrites=new Set(['order','favorite','return']);
function validCustomerWrite(action,bytes){
  const source=bytes.toString('utf8');
  let data;
  try{
    // Keep an ID or version from rounding into another valid integer.
    data=JSON.parse(source,(_key,value,context)=>
      typeof value==='number'&&context.source!==String(value)?null:value);
  }catch{return false}
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  if(!data||typeof data!=='object'||Array.isArray(data)||!Object.hasOwn(data,'id')||!positive(data.id))return false;
  const tracked=action==='order'&&Object.hasOwn(data,'operationId');
  const expected=tracked?3:2;
  if(Object.keys(data).length!==expected||(tracked&&!validOperationId(data.operationId)))return false;
  const valid=action==='order'?Object.hasOwn(data,'version')&&positive(data.version):
    action==='favorite'?Object.hasOwn(data,'saved')&&typeof data.saved==='boolean':
    Object.hasOwn(data,'reason')&&typeof data.reason==='string';
  if(!valid)return false;
  // JSON.parse keeps the last occurrence of a repeated key. Count one colon
  // per field outside strings, even if escapes spell the same key twice.
  let quoted=false,fields=0;
  for(let i=0;i<source.length;i++){
    if(quoted&&source[i]==='\\')i++;
    else if(source[i]==='"')quoted=!quoted;
    else if(!quoted&&source[i]===':'&&++fields>expected)return false;
  }
  return fields===expected;
}

// Route-specific limits bound this read to at most 100,000 bytes. A single
// deadline covers all fragments. The original stream, socket and signal stay
// intact; only hand the body back to the reader after validating every byte.
function receive(req,res,timeout,action){
  const length=Number(req.headers['content-length']);
  const deadline=performance.now()+timeout;
  return new Promise(resolve=>{
    const timer=setTimeout(()=>done(408),timeout).unref();
    function done(status){
      clearTimeout(timer);
      req.off('readable',read);
      req.off('error',closed);
      req.off('close',closed);
      res.off('close',closed);
      resolve(status);
    }
    function closed(){done(0)}
    function read(){
      if(performance.now()>=deadline)return done(408);
      const bytes=req.read(length);
      if(bytes===null)return;
      if(bytes.length!==length||!isUtf8(bytes))return done(400);
      if(customerWrites.has(action)&&!validCustomerWrite(action,bytes))return done(400);
      req.unshift(bytes);
      done(200);
    }
    req.on('readable',read);
    req.once('error',closed);
    req.once('close',closed);
    res.once('close',closed);
  });
}

function respond(res,status,retry,body){
  if(res.destroyed||res.writableEnded)return;
  if(res.headersSent){res.destroy();return}
  const headers={...safeHeaders};
  if(status>=400)headers.Connection='close';
  if(retry)headers['Retry-After']=String(retry);
  const error=status===408?'接收请求内容超时，未提交操作。':
    status===429?'请求过于频繁，请稍后再试。':status>=500?'服务暂时不可用，请稍后再试。':'请求不符合接口要求。';
  res.writeHead(status,headers);
  res.end(body??JSON.stringify({error}));
}

// Install once, before listen(), on a dedicated instance of live/workspace().
// The API is private to the embedding process. It adds no management route.
export function protect({server,auth},options={}){
  if(!server || server.listening || installed.has(server) || typeof auth?.current!=='function' ||
     server.listenerCount('request')!==1 || server.listenerCount('checkContinue') ||
     server.listenerCount('checkExpectation') || server.listenerCount('upgrade') || server.listenerCount('connect')){
    throw Error('Expected a fresh Revive workspace before listen()');
  }
  const {origin='',bodyTimeout=10000}=options;
  if(!Number.isSafeInteger(bodyTimeout)||bodyTimeout<1||bodyTimeout>10000)
    throw Error('Expected a body timeout of 1–10000 ms');
  if(origin!==''&&(typeof origin!=='string'||!origin.startsWith('https://')||new URL(origin).origin!==origin)){
    throw Error('Expected a canonical HTTPS origin without a trailing slash');
  }
  const upstream=server.listeners('request')[0].bind(server);
  async function identity(req){
    try{return await auth.current(req)}
    catch{throw new UpstreamUnavailable('Session service unavailable')}
  }
  // Keep telemetry isolated from both the store and the local control socket.
  // A storage fault must never disable request checks or the existing logger.
  let history;
  function unavailable(){
    history=undefined;
    console.error('Revive defense history unavailable');
    options.onHistoryError?.();
  }
  try{
    const records=createHistory(options.historyFile);
    history=records;
    server.once('close',()=>{try{records.close()}catch{unavailable()}});
  }catch(error){unavailable();if(options.requireHistory)throw error}
  const {admit,control,readPulse}=createPolicy({...options,onEvent(event){
    try{history?.record(event)}catch{unavailable()}
    return options.onEvent?.(event);
  }});
  let reviewing=false, nextReview=0;
  function snapshot(hours){
    const {profile}=control.snapshot(), now=Date.now();
    return {now,hours,profile,...history.read(hours,now)};
  }
  async function review(req,res,user){
    if(req.headers['x-revive-user']!==String(user.id))return respond(res,401);
    let input;
    try{
      const chunks=[];
      for await(const part of req)chunks.push(part);
      input=JSON.parse(Buffer.concat(chunks).toString());
    }catch{return respond(res,400)}
    if(!input||Object.keys(input).length!==3||![6,24].includes(input.hours)||
       !Number.isSafeInteger(input.latestId)||!Number.isSafeInteger(input.total))return respond(res,400);
    const matches=feed=>!feed.truncated&&feed.total>0&&feed.total===input.total&&feed.latest[0]?.id===input.latestId;
    const feed=snapshot(input.hours);
    if(!matches(feed))return respond(res,409);
    if(reviewing||performance.now()<nextReview)return respond(res,429,10);
    reviewing=true;
    nextReview=performance.now()+10000;
    try{
      const owner=await identity(req);
      if(owner?.role!=='owner'||owner.id!==user.id)return respond(res,401);
      const analysis=await options.analyze(feed,req);
      const after=await identity(req);
      if(after?.role!=='owner'||after.id!==user.id)return respond(res,401);
      if(!matches(snapshot(input.hours)))return respond(res,409);
      return respond(res,200,null,JSON.stringify({analysis}));
    }finally{reviewing=false}
  }
  async function guarded(req,res){
    if(!req.socket.remoteAddress)return respond(res,403);
    const peer=clientAddress(req,server.address()?.port,origin);
    const route=peer?classify(req,origin,typeof options.analyze==='function'):{group:'invalid',status:403};
    const receiving=route.method==='POST';
    const lease=admit(peer||req.socket.remoteAddress,route.group,receiving);
    if(lease.status)return respond(res,lease.status,lease.retry);
    let reason='upstream',returned=false,settled=false,status=0;
    const release=()=>{if(returned&&settled)lease.finish(status,reason)};
    res.once('finish',()=>{status=res.statusCode;settled=true;release()});
    res.once('close',()=>{settled=true;release()});
    try{
      if(route.status){
        reason='request';
        return respond(res,route.status);
      }
      // Preserve the existing anonymous-session response and accounting:
      // ambiguous session identity is not an ingress attack count.
      if(route.action!=='asset'&&ambiguousSession(req.headers.cookie,!!origin))return respond(res,401);
      if(receiving){
        const result=await receive(req,res,Math.min(bodyTimeout,server.requestTimeout),route.action);
        if(!result||res.destroyed||req.socket.destroyed){settled=true;return}
        if(result!==200){
          reason='request';
          if(result===408)res.once('finish',()=>req.socket.destroySoon?.());
          return respond(res,result);
        }
        const denied=lease.ready();
        if(denied)return respond(res,denied.status,denied.retry);
      }
      if(route.action==='session')res.setHeader('X-Revive-Defense','1');
      if(route.action==='defense'||route.action==='defense-review'){
        reason='telemetry';
        const user=await identity(req);
        if(!user)return respond(res,401);
        if(user.role!=='owner')return respond(res,403);
        const hours=req.url.endsWith('?hours=6')?6:24;
        if(!history)return respond(res,503);
        try{
          if(route.action==='defense-review')return await review(req,res,user);
          const feed=snapshot(hours);
          if(options.analyze)feed.analysis=await options.analyze(feed);
          // Owner-only, process-local counters. Never forward them to a reviewer
          // or include polling activity in persisted history / review matching.
          return respond(res,200,null,JSON.stringify({...feed,pulse:readPulse()}));
        }catch{return respond(res,503)}
      }
      if(route.action==='shop'){
        try{
          const result=await inspectShop(upstream,req,identity);
          return respond(res,result.status,null,result.body);
        }catch(error){
          if(error instanceof UpstreamUnavailable)throw error;
          reason='egress';
          return respond(res,502);
        }
      }
      if(ownerActions.has(route.action)){
        const user=await identity(req);
        // Never start a write for a client that left during session lookup.
        if(settled||res.destroyed||req.socket.destroyed)return;
        const denial=ownerDenial(user,req.headers['x-revive-user']);
        // Ordinary session denials keep their existing cooldown semantics.
        // They are not counted as confirmed attack or malformed-request blocks.
        if(denial)return respond(res,denial);
      }
      await upstream(req,res);
    }catch(error){
      respond(res,error instanceof UpstreamUnavailable?503:500);
    }finally{
      returned=true;release();
    }
  }
  const dispatch=(req,res)=>guarded(req,res).catch(()=>respond(res,503));
  server.off('request',server.listeners('request')[0]);
  server.on('request',dispatch);
  server.on('checkContinue',dispatch);
  server.maxConnections=Math.min(server.maxConnections??256,256);
  server.maxRequestsPerSocket=Math.min(server.maxRequestsPerSocket||100,100);
  server.headersTimeout=Math.min(server.headersTimeout||10000,10000);
  server.requestTimeout=Math.min(server.requestTimeout||20000,20000);
  installed.add(server);
  return control;
}
