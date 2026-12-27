import {isIP} from 'node:net';
import {createPolicy} from './policy.mjs';
import {inspectShop} from './egress.mjs';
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
  if(req.headersDistinct.host?.length!==1)return;
  if(!origin)return ['127.0.0.1:'+port,'localhost:'+port].includes(host)?peer:undefined;
  if(peer!=='127.0.0.1'||'https://'+host!==origin||proto!=='https')return;
  const family=isIP(ip);
  if(!family||ip.includes('%'))return;
  // Equivalent IPv6 spellings should consume the same quota.
  return family===6?new URL('http://['+ip+']').hostname:ip;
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
  if(query){
    const accepted=route.action==='asset'?/^(lang=(en|zh)|v=[\w.-]{1,64})$/.test(query):
      route.action==='shop'?query==='view=overview':
      ['state','report','defense'].includes(route.action)&&/^hours=(6|24)$/.test(query);
    if(!accepted)return deny(400);
  }
  if(req.headers.expect!==undefined)return deny(417);
  if(req.headers['transfer-encoding']!==undefined)return deny(411);
  if(req.headers['content-encoding']!==undefined)return deny(415);
  const length=req.headers['content-length'];
  if(route.method==='GET'){
    if(length!==undefined&&length!=='0')return deny(400);
    if(route.action!=='asset'&&req.headers['sec-fetch-site']==='cross-site')return deny(403);
  }else{
    if(req.headers.origin!==(origin||'http://'+req.headers.host))return deny(403);
    if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return deny(415);
    if(!length || !/^[1-9]\d*$/.test(length))return deny(411);
    const cap=route.action==='defense-review'?256:route.action==='check'?100000:route.group==='account'?4096:8192;
    if(Number(length)>cap)return deny(413);
  }
  return route;
}

function respond(res,status,retry,body){
  if(res.destroyed||res.writableEnded)return;
  if(res.headersSent){res.destroy();return}
  const headers={...safeHeaders};
  if(status>=400)headers.Connection='close';
  if(retry)headers['Retry-After']=String(retry);
  const error=status===429?'请求过于频繁，请稍后再试。':status>=500?'服务暂时不可用，请稍后再试。':'请求不符合接口要求。';
  res.writeHead(status,headers);
  res.end(body??JSON.stringify({error}));
}

// Install once, before listen(), on a dedicated instance of live/workspace().
// The API is private to the embedding process. It adds no management route.
export function protect({server,auth},options={}){
  if(!server || server.listening || installed.has(server) || typeof auth?.current!=='function' ||
     server.listenerCount('request')!==1 || server.listenerCount('checkContinue') ||
     server.listenerCount('upgrade') || server.listenerCount('connect')){
    throw Error('Expected a fresh Revive workspace before listen()');
  }
  const {origin=''}=options;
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
  const {admit,control}=createPolicy({...options,onEvent(event){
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
    const lease=admit(peer||req.socket.remoteAddress,route.group);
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
          return respond(res,200,null,JSON.stringify(feed));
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
