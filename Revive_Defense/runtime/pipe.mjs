import {once} from 'node:events';
import {lstatSync,chmodSync,unlinkSync} from 'node:fs';
import {timingSafeEqual} from 'node:crypto';
import {isIP,createConnection} from 'node:net';
import {createServer} from 'node:http';
import {protect} from '../defend.mjs';
import {unixConnector} from '../standalone/agent.mjs';
import {siteProfile} from '../onboarding/profile.mjs';
import {advise,saveBaseline} from '../advisor/index.mjs';

function endpoint(site,role){
  return '/run/revive-'+site.id+'-'+role;
}
function local(req,server,path){
  return req.socket.server===server&&server.address()===path&&req.socket.remotePort===undefined;
}
// Compatibility for the existing store and guard, which require a local peer.
// Only an authenticated request from this exact pipe can reach this point.
// Never alter the prototype or accept a client-supplied peer identity.
function acceptPipe(req){
  if(req.socket.remoteAddress===undefined)
    Object.defineProperty(req.socket,'remoteAddress',{value:'127.0.0.1'});
}
async function listen(server,dir){
  const root=lstatSync('/run'), st=lstatSync(dir);
  if(process.platform!=='linux'||!process.getuid()||!root.isDirectory()||root.uid!==0||(root.mode&0o022)||
      !st.isDirectory()||st.uid!==process.getuid()||st.gid===st.uid||!st.gid||
      (st.mode&0o7777)!==0o2710)throw Error('Private service directory required');
  const path=dir+'/http.sock';
  // All launches hold the state directory lock. Only remove the exact dead
  // socket left by this same UID, never a live listener, link or regular file.
  const old=lstatSync(path,{throwIfNoEntry:false});
  if(old){
    if(!old.isSocket()||old.uid!==st.uid||old.gid!==st.gid||old.nlink!==1)throw Error('Unexpected stale path');
    const probe=createConnection({path,signal:AbortSignal.timeout(1000)});
    try{
      await once(probe,'connect');
      throw Error('Service already running');
    }catch(error){
      if(error.code!=='ECONNREFUSED'||lstatSync(path).ino!==old.ino)throw error;
      unlinkSync(path);
    }finally{probe.destroy()}
  }
  server.listen(path);
  try{
    await once(server,'listening');
    const entry=lstatSync(path);
    if(!entry.isSocket()||entry.uid!==st.uid||entry.gid!==st.gid||entry.nlink!==1)
      throw Error('Unexpected pipe identity');
    chmodSync(path,0o660);
  }catch(error){server.close();throw error}
  let closed;
  return ()=>closed??=new Promise((resolve,reject)=>{
    server.close(error=>error?reject(error):resolve());
    server.closeIdleConnections();
  });
}

export async function serveStore(app,input,secret,reviewHandler){
  const site=siteProfile(input), {server,auth}=app;
  const dir=endpoint(site,'origin');
  if(typeof secret!=='string'||!/^[\w-]{43}$/.test(secret)||server.listening||
      server.listenerCount('request')!==1||server.listenerCount('checkContinue'))
    throw Error('Fresh paired store required');
  const expected=Buffer.from(secret);
  const [handler]=server.listeners('request');
  server.off('request',handler);
  const reject=res=>res.writeHead(403,{'Cache-Control':'no-store',Connection:'close','X-Revive-Link-Error':'1'}).end();
  server.on('checkContinue',(_,res)=>reject(res));
  server.on('request',(req,res)=>{
    const headers=req.headers, token=Buffer.from(headers['x-revive-link']||'');
    delete headers['x-revive-link'];
    if(!local(req,server,dir+'/http.sock')||token.length!==expected.length||!timingSafeEqual(token,expected)||
       req.headersDistinct.host?.length!==1||'https://'+headers.host!==site.origin||
       headers['x-forwarded-proto']!=='https'||!isIP(headers['x-real-ip'])||
       headers['x-revive-proxy']!==undefined||headers['x-forwarded-for']!==undefined)return reject(res);
    acceptPipe(req);
    // Rechecking a cookie within a request must not spend another public
    // session request from the merchant's rate limit.
    if(req.url==='/_revive/identity'){
      if(req.method!=='GET'||headers['transfer-encoding']||headers['content-length']!==undefined)
        return reject(res);
      Promise.resolve().then(()=>auth.current(req)).then(user=>{
        const data=user?{id:user.id,name:user.name,role:user.role}:null;
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(data));
      }).catch(()=>res.headersSent?res.destroy():reject(res));
      return;
    }
    if(req.url==='/_revive/review'){
      if(!reviewHandler||req.method!=='POST'||headers.origin!==site.origin||
          headers['content-type']!=='application/json'||!Number.isInteger(Number(headers['content-length']))||
          Number(headers['content-length'])>512)return reject(res);
      reviewHandler(req,res,auth).catch(()=>res.headersSent?res.destroy():reject(res));
      return;
    }
    // A store may implement either a synchronous or an async HTTP handler.
    try{Promise.resolve(handler.call(server,req,res)).catch(()=>res.destroy())}
    catch{res.destroy()}
  });
  return listen(server,dir);
}

export async function serveAgent(input,{link,front:proxySecret,historyFile,onEvent}){
  const site=siteProfile(input);
  if(typeof historyFile!=='string'||!historyFile.startsWith('/'))throw Error('Existing private history file required');
  const records=lstatSync(historyFile);
  if(!records.isFile()||records.nlink!==1||records.uid!==process.getuid()||
     (records.mode&0o777)!==0o600||records.size===0)throw Error('Invalid history file');
  const {front,current,forward,review}=unixConnector(site,link,proxySecret);
  const server=createServer(forward);
  const baselines=new Map();
  let healthy=true;
  const policy=protect({server,auth:{current}},{origin:site.origin,historyFile,onEvent,
    requireHistory:true,onHistoryError(){healthy=false},
    async analyze(feed,req){
      // At most two completed snapshots and one current sample per window.
      const key=feed.hours, age=key*3600000;
      const series=baselines.get(key)||[];
      const baseline=series.findLast(row=>row.now<feed.now-age&&row.now>=feed.now-2*age);
      if(!req&&!feed.truncated&&(!series.length||feed.now-series.at(-1).now>age)){
        series.push(saveBaseline(feed));
        baselines.set(key,series.slice(-3));
      }
      return advise(feed,{baseline,review:req?summary=>review(req,summary):undefined});
    }
  });
  const stop=await listenEntry(server,site,front);
  return {policy,async close(){
    await stop();
    if(!healthy||policy.snapshot().active)throw Error('Incomplete history or undrained agent');
  }};
}

export function listenEntry(server,input,front){
  const dir=endpoint(siteProfile(input),'entry');
  function authenticate(req){
    const isLocal=local(req,server,dir+'/http.sock');
    front.authenticate(req);
    if(!isLocal)delete req.headers['x-forwarded-proto'];
    if(isLocal&&req.headers['x-forwarded-proto']==='https')acceptPipe(req);
  }
  for(const event of ['request','checkContinue'])server.prependListener(event,authenticate);
  return listen(server,dir);
}
