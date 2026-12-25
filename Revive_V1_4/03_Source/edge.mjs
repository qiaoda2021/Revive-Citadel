// The build embeds the cloud shell without directory fixtures; this module never contacts another host.
const page=/*HTML*/'';
const policy=/*POLICY*/'';
const gate=ReviveTraffic.guard();
const counts=new Map();
let clock=0;
function record(result,now){
 if(result.status===200&&result.action==='allow')return;
 const key=result.status+':'+result.reasons.join('|');
 const old=counts.get(key);
 const entry=old&&now-old.start<60_000?old:{start:now,n:0};
 counts.set(key,entry);entry.n++;
 // Bounded, low-cardinality logs. No address, path, request body, visitor or session ID.
 if([1,5,20,100].includes(entry.n))console.info(JSON.stringify({event:'guard',utc:new Date(now).toISOString(),
   status:result.status,decision:result.action,scope:result.scope,reason:result.reasons,occurrences:entry.n}));
}
export function serve(request,network,log){
 const path=new URL(request.url).pathname;
 const head=request.method==='HEAD', home=path==='/'||path==='/index.html', icon=path==='/favicon.ico';
 const robots=path==='/robots.txt';
 const type=(!head&&request.method!=='GET')?'method':home||icon||robots?'read':path==='/__revive_decoy__'?'bait':'missing';
 // Do not retain arbitrary paths. A small bucket represents diversity only.
 let bucket=0;
 for(let i=0;i<Math.min(160,path.length);i++)bucket=(31*bucket+path.charCodeAt(i))%257;
 const now=clock=Math.max(Date.now(),clock);
 const result=type==='read'&&(icon||robots||head)?{status:200,action:'allow'}:
  gate.decide({route:home?'home':'p'+bucket,network,type},now);
 record(result,now);
 const headers={'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store',
  'Content-Security-Policy':policy,'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()','X-Revive-Guard':'1.4'};
 let status=result.status,body='';
 if(status===429){headers['Retry-After']=String(result.retryAfter);body='Too many requests. Please wait.'}
 else if(status===405){headers.Allow='GET, HEAD';body='Method not allowed.'}
 else if(status===404)body='Not found.';
 else if(icon)status=204;
 else if(robots)body='User-agent: *\nDisallow: /\n';
 else {headers['Content-Type']='text/html; charset=utf-8';body=page}
 if(log&&!icon&&!robots)log(home?'home':type==='bait'?'decoy':'unknown',status,result);
 return new Response(head||status===204?null:body,{status,headers});
}
export default {fetch(request,env,ctx){
 const url=new URL(request.url);
 if(['/admin','/admin/','/api/monitor','/api/monitor/export'].includes(url.pathname))return monitor(request,url,env,ctx);
 // Do not trust X-Forwarded-For, cookies or client identity claims. Network signal is optional.
 const addr=request.cf && request.headers.get('CF-Connecting-IP');
 const network=addr&&/^[a-fA-F0-9:.]{2,45}$/.test(addr)&&addr!=='2a06:98c0:3600::103'?addr:undefined;
 if(['/api/shop','/admin/orders','/api/owner/orders','/api/owner/profile','/api/owner/decision'].includes(url.pathname))return shop(request,url,env,ctx,network);
 if(env?.DB&&ctx?.waitUntil&&url.pathname==='/'&&request.method==='GET')ctx.waitUntil(seedCatalog(env.DB).catch(()=>console.error('revive.seed_unavailable')));
 try{return serve(request,network,(resource,status,outcome)=>persist(env,ctx,request,resource,status,outcome.action,outcome.reasons,outcome.retryAfter));
 }catch{
  persist(env,ctx,request,'other',500,'error',['internal']);
  return json({error:'internal'},500);
 }
}};
