// Dedicated guest entry. No vault, installation endpoints, arbitrary sites or user input.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync,chmodSync} from 'node:fs';
import {center,InputError} from '../onboarding/center/state.mjs';

const base='/revive/demo/';
const files=new Map(['index.html','app.js','app.css','crane.svg'].map((name,i)=>[
  base+(i?name:''),[readFileSync(new URL(name,import.meta.url)),['text/html','text/javascript','text/css','image/svg+xml'][i]]
]));
const headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Opener-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
};
const actions=new Set(['verify','install','check','observe','approve','activate','probe','trial','end']);
const idle=600000, lifetime=1800000;
export function guestServer({origin,now=Date.now,capacity=3,limit=36}){
  const host=new URL(origin).host;
  const sessions=new Map();
  let labs=0,closing=false;
  const pending=new Set();
  const expired=s=>now()>=s.until||now()>=s.deadline;
  async function discard(s){
    if(s.disposal)return s.disposal;
    s.busy=true;
    s.disposal=(async()=>{
      try{await s.flow.close()}
      finally{
        sessions.delete(s.key);
        if(s.lab)labs--;
      }
    })();
    return s.disposal;
  }
  function sweep(){
    for(const s of sessions.values())if(!s.busy&&expired(s))discard(s).catch(()=>{});
  }
  const timer=setInterval(sweep,15000).unref();
  async function handle(req,res){
    const send=(status,body,type='application/json')=>{
      const bytes=Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body));
      res.writeHead(status,{...headers,'Content-Type':type+'; charset=utf-8','Content-Length':bytes.length}).end(bytes);
    };
    const fail=(code,error)=>send(code,{error});
    if(closing||req.headersDistinct.host?.length!==1||req.headers.host!==host)return fail(403,'访问地址不正确');
    const asset=files.get(req.url);
    if(asset&&['GET','HEAD'].includes(req.method))return send(200,...asset);
    if(req.url!==base+'session'||req.method!=='POST')return fail(404,'没有这个页面');
    const h=req.headers;
    if(h.origin!==origin||req.headersDistinct.origin?.length!==1||
       (h['sec-fetch-site']&&h['sec-fetch-site']!=='same-origin')||
       h['x-demo']!=='1'||h['transfer-encoding']||h['content-encoding']||
       h['content-type']!=='application/json'||!(Number(h['content-length'])<=256))
      return fail(403,'请从演示页操作');
    const chunks=[];
    for await(const b of req)chunks.push(b);
    let data;
    try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{}
    if(!data||!Object.hasOwn(data,'action')||!Object.hasOwn(data,'revision')||
      typeof data.action!=='string'||!Number.isSafeInteger(data.revision)||
      Object.keys(data).length!==2)return fail(400,'操作格式有误');
    const {action,revision}=data;
    sweep();
    let s=sessions.get(h['x-demo-session']);
    if(action==='add'&&revision===0&&!h['x-demo-session']){
      if(sessions.size>=limit)return fail(503,'体验人数较多，请稍后重试');
      const key=randomBytes(32).toString('base64url');
      s={key,flow:center(),until:now()+idle,deadline:now()+lifetime};
      sessions.set(key,s);
    }else{
      if(action!=='state'&&!actions.has(action))return fail(400,'仅开放演练操作');
      if(!s||expired(s))return fail(401,'体验已结束，请重新开始');
      if(s.busy)return fail(409,'操作正在进行，请稍后刷新');
      if(action==='state')return send(200,{state:s.flow.read()});
      const state=s.flow.read();
      if(state.revision!==revision)return fail(409,'进度已更新，请刷新页面');
      if(action==='end'){await discard(s);return send(200,{ended:true})}
      if(action==='observe'&&state.dna?.ok)return fail(409,'已完成验证');
      if(action==='install'&&state.step===3&&!s.lab){
        if(labs>=capacity)return fail(503,'演练店铺都在使用中，请稍后重试');
        labs++;s.lab=true;
      }
    }
    s.busy=true;
    try{
      const state=await s.flow.apply(action==='add'?{action,revision,mode:'demo'}:{action,revision});
      s.until=now()+idle;
      send(200,{state,...(action==='add'?{key:s.key}:{})});
    }catch(error){
      if(error instanceof InputError)return fail(409,error.message);
      await discard(s);
      fail(500,'临时店铺无法继续，请重新开始');
    }finally{s.busy=false}
  }
  const server=createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:8000},(req,res)=>{
    const work=handle(req,res).catch(()=>res.destroy()).finally(()=>pending.delete(work));
    pending.add(work);
  });
  server.on('checkContinue',(_,res)=>res.writeHead(417,headers).end());
  return {server,async close(){
    closing=true;
    clearInterval(timer);
    const stop=new Promise(resolve=>server.close(resolve));
    server.closeAllConnections();
    await Promise.allSettled([...pending]);
    await Promise.allSettled([...sessions.values()].map(discard));
    await stop;
  }};
}

if(import.meta.main){
  process.umask(0o077);
  const origin=process.env.DEMO_ORIGIN;
  if(!origin||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('HTTPS origin required');
  const socket='/run/revive-showcase/http.sock';
  const app=guestServer({origin});
  app.server.listen(socket,()=>chmodSync(socket,0o660));
  process.once('SIGTERM',()=>app.close());
}
