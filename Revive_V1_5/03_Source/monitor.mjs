// Sites dispatch authenticates the visitor. These headers are only trusted inside the hosted Worker.
const adminPage=/*ADMIN*/'';
const adminPolicy=/*ADMIN_POLICY*/'';
const dayMs=86400000;
let lastWriteFailure=0;
const ownerHeaders={'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':adminPolicy,'X-Robots-Tag':'noindex, nofollow','X-Revive-Guard':'1.5'};
function privateReply(body,status=200,mime='text/html; charset=utf-8',extra={}){
 return new Response(body,{status,headers:{...ownerHeaders,'Content-Type':mime,...extra}})
}
const json=(v,status=200,extra)=>privateReply(JSON.stringify(v),status,'application/json; charset=utf-8',extra);
function entry(wrong){
 return '<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Revive · 站主登录</title><style>body{background:#edf4f2;color:#183633;font:16px/1.7 system-ui;margin:0}main{margin:14vh auto 0;max-width:425px;padding:36px;border:1px solid #d2e6df;border-radius:22px;background:white}b{color:#087765;font-size:21px}p{color:#516b68}h1{margin:16px 0 0;font-size:28px}a{color:#07695c;text-decoration:none}a:first-of-type{display:block;padding:12px 20px;margin:28px 0 18px;background:#07695c;border-radius:12px;color:white;text-align:center;font-weight:bold}</style><main><b>Revive　/　V1.5</b><h1>'+
 (wrong?'此账号没有管理员权限':'管理员登录')+'</h1><p>'+(wrong?'请退出当前账号，再用已配置的站主账号登录。':'请使用指定的 ChatGPT 管理员账号登录，查看安全监控、客户库、订单与商品。')+
 '</p><a target="_top" href="'+(wrong?'/signout-with-chatgpt?return_to=%2Fadmin':'/signin-with-chatgpt?return_to=%2Fadmin')+'">'+(wrong?'退出并更换账号':'使用 ChatGPT 登录')+'</a><a href="/">返回公开演示</a></main></html>';
}
const methodOf=req=>['GET','HEAD','POST','OPTIONS','PUT','DELETE','PATCH'].includes(req.method)?req.method:'OTHER';
function persist(env,ctx,req,resource,status,decision,reasons=[],wait=0){
 if(!env?.DB){lastWriteFailure=Date.now();return}
 const at=Date.now();
 const priority=Number([403,429].includes(status)||status>=500||resource==='decoy'||reasons.includes('distributed'));
 const save=async()=>{
  const db=env.DB;
  const result=await db.batch([
   db.prepare('INSERT INTO guard_events(at,method,resource,status,decision,reason,priority,wait) VALUES(?,?,?,?,?,?,?,?)')
     .bind(at,methodOf(req),resource,status,decision,reasons.join(',')||'ok',priority,wait),
   db.prepare('DELETE FROM guard_events WHERE at < ?').bind(at-7*dayMs),
   db.prepare('DELETE FROM guard_events WHERE id <= (SELECT MAX(id) FROM guard_events) - 10000')
  ]);
  if(result.some(r=>!r.success))throw Error('write failure');
 };
 const write=save().catch(()=>{lastWriteFailure=Date.now();console.error('revive.audit_unavailable')});
 if(ctx?.waitUntil)ctx.waitUntil(write);else return write;
}
async function report(db,url,download){
 const now=Date.now(),m=Number(url.searchParams.get('minutes')||60);
 if(![15,60,1440,10080].includes(m))return json({error:'range'},400);
 const since=now-m*60000,span=m*1000;
 const select='SELECT id,at,method,resource,status,decision,reason,priority,wait FROM guard_events WHERE at>=?';
 if(download){
  const r=await db.prepare(select+' ORDER BY id DESC LIMIT 10000').bind(since).all();
  if(!r.success)throw Error('export');
  return json({scope:'Worker requests only; no upstream blocks or business payloads',since,now,events:r.results},200,{'Content-Disposition':'attachment; filename="Revive-events-'+now+'.json"'});
 }
 const only=url.searchParams.get('alerts')==='1';
 const sql="SELECT CAST((at-?)/? AS INTEGER) AS slot,count(*) AS hits, SUM(CASE WHEN decision='allow' OR decision='watch' THEN 1 ELSE 0 END) AS passed,SUM(CASE WHEN status IN (401,403,405) THEN 1 ELSE 0 END) AS denied,SUM(CASE WHEN status=429 THEN 1 ELSE 0 END) AS limited,SUM(CASE WHEN status=404 THEN 1 ELSE 0 END) AS misses,SUM(CASE WHEN status>=500 THEN 1 ELSE 0 END) AS errors,SUM(priority) AS alerts,SUM(CASE WHEN resource IN ('admin','report') AND status IN (401,403) THEN 1 ELSE 0 END) AS protectedDenials,SUM(CASE WHEN resource IN ('profile','orders','decision','directory','inventory','productEdit') AND status IN (401,403) THEN 1 ELSE 0 END) AS bizDenied,SUM(CASE WHEN resource='profile' AND status=200 THEN 1 ELSE 0 END) AS profiles,SUM(CASE WHEN resource='decision' AND status=200 THEN 1 ELSE 0 END) AS modified,SUM(CASE WHEN resource='productEdit' AND status=200 THEN 1 ELSE 0 END) AS productWrites,SUM(CASE WHEN resource='export' AND status=200 THEN 1 ELSE 0 END) AS exported,MAX(CASE WHEN priority=1 THEN id ELSE 0 END) AS alertId,MAX(CASE WHEN resource='home' AND method='GET' AND status=200 THEN at ELSE 0 END) AS homeAt FROM guard_events WHERE at>=? GROUP BY slot ORDER BY slot";
 const [series,recent,last,retained]=await db.batch([
  db.prepare(sql).bind(since,span,since),
  db.prepare(select+(only?' AND priority=1':'')+' ORDER BY id DESC LIMIT 200').bind(since),
  db.prepare(select+' AND priority=1 ORDER BY id DESC LIMIT 1').bind(since),
  db.prepare('SELECT MIN(at) AS oldest, count(*) AS total FROM guard_events')
 ]);
 if([series,recent,last,retained].some(e=>!e.success))throw Error('read');
 return json({since,now,span,series:series.results,events:recent.results,alert:last.results[0]||null,retained:retained.results[0],writeIssue:lastWriteFailure>now-600000});
}
async function monitor(request,url,env,ctx){
 const pageRoute=url.pathname==='/admin'||url.pathname==='/admin/';
 const resource=pageRoute?'admin':'report';
 const {authenticated,owner}=identity(request,env);
 if(request.method!=='GET'){
  await persist(env,ctx,request,resource,405,'deny',['verb']);return json({error:'method'},405,{Allow:'GET'});
 }
 if(!owner){
  const status=authenticated?403:pageRoute?200:401;
  await persist(env,ctx,request,resource,status,status===200?'login':'deny',[authenticated?'ownerOnly':'signIn']);
  return pageRoute?privateReply(entry(authenticated),status):json({error:'unauthorized'},status);
 }
 if(pageRoute){
  await persist(env,ctx,request,resource,200,'allow',['ownerView']);
  return privateReply(adminPage);
 }
 // Successful dashboard polls are excluded from the public traffic chart.
 try{
  const downloading=url.pathname==='/api/monitor/export';
  const data=await report(env.DB,url,downloading);
  if(downloading&&data.ok)await persist(env,ctx,request,'export',200,'allow',['ownerExport']);
  return data;
 }catch{
  console.error('revive.monitor_unavailable');return json({error:'unavailable'},503);
 }
}
