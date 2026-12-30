// Local reverse proxy for the Revive HTTP contract. Only this module owns
// policy and telemetry. It never imports the merchant app or opens its database.
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import {protect,UpstreamUnavailable} from '../defend.mjs';
import {frontProxy,secureCookie,secureSession,secureIdentity} from './https-origin.mjs';

const host='127.0.0.1';
const responseFields=['content-type','content-disposition','content-security-policy',
  'x-content-type-options','referrer-policy','retry-after'];
const loginActions=['/api/revive/setup','/api/revive/login','/api/revive/logout','/api/revive/register'];
const sessionPath='/api/revive/session';
const shopPath='/api/revive/shop';
const limit=4*1024*1024;
const offline=()=>new UpstreamUnavailable('Store or session unavailable');

async function collect(stream,cap){
  let length=0;
  const chunks=[];
  for await(const chunk of stream){
    length+=chunk.length;
    if(length>cap)throw new RangeError('Response exceeds limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,length);
}

// Only a paired loopback service may receive requests. Never copy a browser's
// target, Host, forwarding headers, authorization or unrelated local cookies.
function connector({port,secret,cookieName,available},front,socketPath){
  if((!socketPath&&(!Number.isInteger(port)||port<1||port>65535))||
     typeof secret!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(secret)||typeof cookieName!=='string'||
     (front?cookieName!=='__Host-revive':!/^revive_lab_[a-f0-9]{16}$/.test(cookieName))||
     typeof available!=='function')throw Error('Invalid local pairing');
  const prefix=cookieName+'=';
  function cookie(req){
    const values=(req.headers.cookie||'').split(/;\s*/).filter(field=>field.startsWith(prefix));
    if(values.length===1&&/^[\w-]{43}$/.test(values[0].slice(prefix.length)))
      return front?values[0]:'revive_local='+values[0].slice(prefix.length);
  }
  async function open(req,path,method,body){
    if(!available())throw offline();
    const headers={'x-revive-link':secret};
    if(front){
      headers.host=front.host;
      headers['x-forwarded-proto']='https';
      headers['x-real-ip']=req.headers['x-real-ip']; // authenticated and checked by protect()
    }
    const session=cookie(req);
    if(session)headers.cookie=session;
    if(method==='POST'){
      // protect() has already checked the external Origin and content type.
      headers.origin=front?'https://'+front.host:'http://'+host+':'+port;
      headers['content-type']='application/json';
      headers['content-length']=body.length;
      if(req.headers['x-revive-user']!==undefined)headers['x-revive-user']=req.headers['x-revive-user'];
    }
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(20000)]);
    // No redirects, environment proxy, retries or untrusted destination.
    return new Promise((resolve,reject)=>{
      const target=socketPath?{socketPath}:{host,port};
      const out=request({...target,path,method,headers,signal,agent:false},response=>{
        if((socketPath&&response.headers['x-revive-link-error']!==undefined)||
           (response.headers['content-encoding']&&response.statusCode<400)||response.statusCode===101){
          response.destroy();reject(offline());return;
        }
        resolve(response);
      });
      out.once('error',()=>reject(offline()));
      out.end(body);
    });
  }
  // Only relay the store's optional public view tag on the session route.
  function relayView(response,res){
    const tag=response.headers['x-revive-view'];
    if(typeof tag==='string'&&/^[0-9a-f]{32}$/.test(tag))res.setHeader('X-Revive-View',tag);
  }
  async function sessionInfo(req,internal=false,client){
    try{
      const response=await open(req,internal?'/_revive/identity':sessionPath,'GET');
      if(!internal&&response.statusCode===429){
        response.destroy();
        return {limited:true};
      }
      const bytes=await collect(response,8192);
      if(response.statusCode!==200||!/^application\/json(?:;|$)/i.test(response.headers['content-type']))throw offline();
      if(internal)return {user:secureIdentity(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))};
      if(front){
        const data=secureSession(bytes);
        if(client&&data.user?.role==='owner')relayView(response,client);
        return data;
      }
      const {user}=JSON.parse(bytes.toString());
      if(user===null)return {user:null};
      if(!Number.isSafeInteger(user?.id)||user.id<=0||!['member','owner'].includes(user.role)||
         typeof user.name!=='string'||!user.name||user.name.length>64)throw offline();
      return {user:{id:user.id,role:user.role,name:user.name}};
    }catch{throw offline()}
  }
  async function current(req){
    if(!cookie(req))return null;
    const data=await sessionInfo(req,Boolean(socketPath));
    if(data.limited)throw offline();
    return data.user;
  }
  async function forward(req,res){
    const path=req.url.split('?',1)[0];
    if(front&&path===sessionPath){
      const data=await sessionInfo(req,false,res);
      res.writeHead(data.limited?429:200,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});
      res.end(JSON.stringify(data.limited?{error:'请求过于频繁，请稍后再试。'}:data));
      return;
    }
    const shop=path===shopPath;
    const body=req.method==='POST'?await collect(req,100000):undefined;
    // HEAD needs exactly the same validation as GET. The public HTTP server
    // suppresses the body after inspectShop has checked it.
    const response=await open(req,req.url,shop?'GET':req.method,body);
    const {headers,statusCode}=response;
    if(shop){
      if(statusCode>=400&&statusCode<=599){
        // Discard upstream errors before parsing, including plain-text or
        // empty errors. The existing guard supplies a generic JSON response.
        response.destroy();
        res.writeHead(statusCode,{'Content-Type':'application/json'}).end('{}');
        return;
      }
      let bytes;
      try{bytes=await collect(response,limit)}
      catch(error){if(error instanceof RangeError)throw error;throw offline()}
      // The supplied reply buffers data inside inspectShop. No upstream
      // headers or unvalidated bytes go to the client on this route.
      res.writeHead(statusCode,{'Content-Type':headers['content-type']});
      res.end(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      return;
    }
    const unsupported=front&&path.startsWith('/api/revive/')&&
      ((statusCode!==200&&statusCode<400)||!/^application\/json(?:;|$)/i.test(headers['content-type']));
    if(headers['content-encoding']||unsupported||(front&&statusCode>=500)){response.destroy();throw offline()}
    const selected={'cache-control':'no-store'};
    if(path===sessionPath&&statusCode===200)relayView(response,res);
    for(const field of responseFields)if(headers[field])selected[field]=headers[field];
    if(path==='/'&&statusCode===302&&headers.location==='/revive')selected.location='/revive';
    if(front&&loginActions.includes(path)){
      if(!secureCookie(path,statusCode,headers['set-cookie'])){response.destroy();throw offline()}
      if(statusCode===200)selected['set-cookie']=headers['set-cookie'][0];
    }else if(loginActions.includes(path)&&headers['set-cookie']){
      const values=headers['set-cookie'];
      if(values.length!==1||!/^revive_local=(?:[\w-]{43})?; Path=\/; SameSite=Strict; HttpOnly; Max-Age=\d+$/.test(values[0])){
        response.destroy();throw offline();
      }
      selected['set-cookie']=values[0].replace(/^revive_local=/,prefix);
    }
    res.writeHead(statusCode,selected);
    await pipeline(response,res);
  }
  async function review(req,summary){
    if(!socketPath)throw offline();
    const response=await open(req,'/_revive/review','POST',Buffer.from(JSON.stringify(summary)));
    const data=await collect(response,1024);
    if(response.statusCode!==200)throw offline();
    return JSON.parse(data.toString());
  }
  return {current,forward,review};
}

// Linux services have no TCP alternative. The path is derived only from the
// operator's site id. Its parent is provisioned for the store and agent pair.
export function unixConnector({id,origin,fixedIPv4},secret,proxySecret){
  if(process.platform!=='linux'||typeof id!=='string'||!/^[a-z][a-z0-9-]{1,19}$/.test(id))
    throw Error('Invalid site identity');
  const front=frontProxy(origin,proxySecret,secret,fixedIPv4);
  if(!front)throw Error('HTTPS required');
  const link=connector({secret,cookieName:'__Host-revive',available:()=>true},front,
    '/run/revive-'+id+'-origin/http.sock');
  return {front,...link};
}

export async function startAgent(pair,{historyFile=':memory:',port=0,onEvent,origin,proxySecret,fixedIPv4}={}){
  const front=frontProxy(origin,proxySecret,pair.secret,fixedIPv4);
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port');
  const {current,forward}=connector(pair,front);
  const server=createServer(forward);
  const policy=protect({server,auth:{current}},{historyFile,onEvent,origin});
  if(front){
    server.prependListener('request',front.authenticate);
    server.prependListener('checkContinue',front.authenticate);
  }
  server.listen(port,host);
  try{await once(server,'listening')}
  catch(error){server.close();throw error}
  return {
    url:'http://'+host+':'+server.address().port,
    policy,
    close:()=>new Promise(resolve=>{
      server.close(resolve);
      const timer=setTimeout(()=>server.closeAllConnections(),3000).unref();
      server.once('close',()=>clearTimeout(timer));
    })
  };
}
