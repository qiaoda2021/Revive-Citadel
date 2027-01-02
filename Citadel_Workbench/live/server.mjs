import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {isIP} from 'node:net';
import {resolve,join} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {accounts,reject} from './auth.mjs';
import {shop} from './shop.mjs';
import {guard} from './guard.mjs';
import {inspect,aiReady} from './checks.mjs';
import {settings} from './settings.mjs';

const files=new Map(['index.html','app.js','app.css'].map((file,i)=>[i?'/revive/'+file:'/revive',
  [['text/html','text/javascript','text/css'][i]+'; charset=utf-8',readFileSync(new URL(file,import.meta.url))]]));
const types=new Set(['product','order','favorite','return','decision']);
const minute=60000, hr=60*minute;
async function body(req) {
  if(req.headers['content-type']?.split(';')[0]!=='application/json')reject(415,'请求格式不正确。');
  let size=0, parts=[];
  for await(const part of req){
    if((size+=part.length)>100000) reject(413,'输入过长。');
    parts.push(part);
  }
  let input;
  try {input=JSON.parse(Buffer.concat(parts).toString())}catch{reject(400,'无法解析请求。')}
  if(!input||Array.isArray(input)||typeof input!=='object')reject(400,'无效输入。');
  return input;
}

export function workspace({filename=':memory:',ai={},interval=15*minute,origin='',setupFile='',protectedLocal=false}={}) {
  const online=!!origin;
  if(online && (new URL(origin).protocol!=='https:' || new URL(origin).origin!==origin))
    throw new Error('REVIVE_ORIGIN 必须为 HTTPS 站点地址，末尾不带 /');
  const key=setupFile && existsSync(setupFile)?readFileSync(setupFile,'utf8').trim():'';
  if(key&&!/^[A-Za-z0-9_-]{43}$/.test(key))throw new Error('Invalid setup key file');
  const db=new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, at INTEGER, actor TEXT, kind TEXT, detail TEXT, level TEXT);
    CREATE TABLE IF NOT EXISTS traffic(at INTEGER, endpoint TEXT, status INTEGER);
    CREATE INDEX IF NOT EXISTS traffic_time ON traffic(at);
    CREATE TABLE IF NOT EXISTS inspections(id INTEGER PRIMARY KEY,at INTEGER,kind TEXT,level TEXT,engine TEXT,findings TEXT);
    CREATE TABLE IF NOT EXISTS return_checks(order_id INTEGER PRIMARY KEY REFERENCES orders(id),at INTEGER,level TEXT,findings TEXT);
  `);
  const auth=accounts(db,online,key,protectedLocal);
  const models=settings(db,filename,ai);
  function syncSetup(){
    if(!setupFile)return;
    if(!auth.setupKey)rmSync(setupFile,{force:true});
    else if(!key)writeFileSync(setupFile,auth.setupKey+'\n',{mode:0o600,flag:'wx'});
  }
  syncSetup();
  const store=shop(db);
  const audit=(user,kind,detail,level='pass')=>db.prepare('INSERT INTO activity(at,actor,kind,detail,level) VALUES(?,?,?,?,?)')
    .run(Date.now(),user?.name??'系统',kind,detail,level);
  const rules=guard(db,store,audit);
  function tx(fn){
    db.exec('BEGIN IMMEDIATE');
    try {const r=fn();db.exec('COMMIT');return r}
    catch(err){db.exec('ROLLBACK');throw err}
  }
  function patrol(user) {
    db.prepare('DELETE FROM traffic WHERE at<?').run(Date.now()-7*24*hr);
    return rules.patrol(user);
  }
  function auto(){
    try {tx(()=>patrol(null))}
    catch {audit(null,'巡检异常','未完成巡检，请检查数据库与服务日志。','block')}
  }
  auto();
  const timer=interval?setInterval(auto,interval).unref():null;
  function state(hours,report=false) {
    const now=Date.now(),start=now-hours*hr;
    // The chart, recent rows and full export share one half-open window.
    const windowSQL='FROM traffic WHERE at>=? AND at<?';
    const buckets=db.prepare(`SELECT CAST((at-?)/3600000 AS INTEGER) AS i, count(*) AS n,sum(status IN (401,403,429)) AS denied ${windowSQL} GROUP BY i`).all(start,start,now);
    const trend=Array.from({length:hours},(_,i)=>{
      const b=buckets.find(x=>x.i===i);
      return {at:start+i*hr,n:b?.n||0,denied:b?.denied||0};
    });
    return {now,hours,trend,interval,
      traffic:db.prepare(`SELECT * ${windowSQL} ORDER BY rowid DESC LIMIT ?`).all(start,now,report?-1:100),
      activity:db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT ?').all(report?-1:100),
      inspections:db.prepare('SELECT * FROM inspections ORDER BY id DESC LIMIT ?').all(report?-1:50).map(r=>({...r,findings:JSON.parse(r.findings)})),
      count:db.prepare('SELECT count(*) AS n FROM inspections').get().n,
      ...rules.state()};
  }
  const limits=new Map();
  function throttle(key,n) {
    const now=Date.now();
    if(limits.size>5000)for(const [k,b] of limits)if(b.until<=now)limits.delete(k);
    let b=limits.get(key);
    if(!b||b.until<=now){b={until:now+minute,n:0};limits.set(key,b)}
    if(++b.n>n)reject(429,'操作过于频繁，请稍后再试。');
  }
  const server=createServer(async(req,res)=>{
    const headers={
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    };
    let endpoint='';
    function send(status,data,type='application/json; charset=utf-8'){
      const payload=Buffer.isBuffer(data)?data:JSON.stringify(data);
      if(endpoint)db.prepare('INSERT INTO traffic VALUES(?,?,?)').run(Date.now(),endpoint,status);
      res.writeHead(status,{...headers,'Content-Type':type});res.end(payload);
    }
    try {
      const host=req.headers.host,port=server.address().port;
      let ip=req.socket.remoteAddress;
      if(online){
        if(ip!=='127.0.0.1'||'https://'+host!==origin||req.headers['x-forwarded-proto']!=='https'||!isIP(req.headers['x-real-ip']))
          reject(403,'请使用正确的 HTTPS 地址。');
        ip=req.headers['x-real-ip'];
      }else if(!['127.0.0.1:'+port,'localhost:'+port].includes(host))reject(403,'只允许本机访问。');
      const url=new URL(req.url,origin||'http://'+host);
      const path=['/revive/','/revive.html'].includes(url.pathname)?'/revive':url.pathname;
      const post=req.method==='POST';
      if(!post&&!['GET','HEAD'].includes(req.method))reject(405,'不支持该请求。');
      if(!post&&path==='/'){res.writeHead(302,{...headers,Location:'/revive'});res.end();return}
      if(!post&&path==='/favicon.ico'){res.writeHead(204,headers);res.end();return}
      if(!post&&files.has(path)){const [type,bytes]=files.get(path);send(200,bytes,type);return}
      if(!path.startsWith('/api/revive/'))reject(404,'页面不存在。');
      const action=path.slice('/api/revive/'.length);
      const access=['setup','login','register','logout'].includes(action);
      const measure=access||types.has(action)||action==='shop';
      if(measure)endpoint=action;
      if(post&&req.headers.origin!==(origin||'http://'+host))reject(403,'来源不匹配，请从工作台操作。');
      if(!post&&req.headers['sec-fetch-site']==='cross-site')reject(403,'不支持跨站请求。');
      throttle(ip,600);
      const input=post?await body(req):null;
      const user=auth.current(req);
      if(action==='shop'&&!post&&user?.role==='owner'&&url.searchParams.get('view')==='overview')endpoint='';
      if(post&&!access&&req.headers['x-revive-user']!==undefined&&String(user?.id)!==req.headers['x-revive-user'])
        reject(401,'登录账号已变化，请重新打开工作台。');
      if(!post&&action==='session'){
        if(user?.role==='owner')res.setHeader('X-Revive-View',auth.viewTag(req));
        return send(200,{user:user||null,setup:!auth.ownerExists(),ai:user?.role==='owner'&&models.enabled(),online});
      }
      if(post&&access) {
        if(action==='logout'){auth.logout(req,res);return send(200,{})}
        throttle('auth'+ip,15);
        const account=await auth.login(req,res,action,input);
        if(action==='setup')syncSetup();
        audit(account,action==='login'?'登录':'创建账号',account.role==='owner'?'店主':'顾客');
        return send(200,{user:account});
      }
      if(!post&&action==='shop'){
        const data=store.read(user);
        if(user?.role==='owner'){
          const checks=new Map(db.prepare('SELECT * FROM return_checks').all().map(c=>[c.order_id,c]));
          for(const order of data.orders){
            const c=checks.get(order.id);
            if(c)order.check={at:c.at,level:c.level,findings:JSON.parse(c.findings)};
          }
        }
        return send(200,data);
      }
      if(!user)reject(401,'请先登录。');
      const saveReturn=db.prepare('INSERT OR REPLACE INTO return_checks VALUES(?,?,?,?)');
      if(post&&types.has(action)) {
        const review=action==='return'&&typeof input.reason==='string'&&input.reason.length<=500
          ? await inspect({kind:'content',text:input.reason}) : null;
        const result=tx(()=>{
          const {message,replayed}=store.submit(user,action,input,rules.current());
          if(replayed)return {message};
          if(review)saveReturn.run(input.id,Date.now(),review.level,JSON.stringify(review.findings));
          audit(user,'商城',message,review?.level||'pass');
          return {message};
        });
        return send(200,result);
      }
      if(user.role!=='owner')reject(403,'仅店主可以访问。');
      if(action==='ai-settings'){
        if(!post)return send(200,models.summary());
        if(!Number.isSafeInteger(input.revision))reject(400,'请刷新配置后重试。');
        if(input.action==='test'){
          const result=await models.test(input,()=>throttle('model-test'+user.id,6));
          if(auth.current(req)?.id!==user.id)reject(401,'请重新登录。');
          return send(200,result);
        }
        return send(200,tx(()=>{
          const result=models.change(input);
          audit(user,'AI 模型配置',result.message);
          return result;
        }));
      }
      if(post&&action==='review-returns'){
        if(!Array.isArray(input.ids)||!input.ids.length||input.ids.length>100||!input.ids.every(Number.isSafeInteger))
          reject(400,'每批请选择 1 至 100 笔退货单。');
        const get=db.prepare("SELECT id,reason FROM orders WHERE id=? AND status!='placed'");
        const batch=[];
        for(const id of new Set(input.ids)){
          const row=get.get(id);
          if(!row)reject(409,'退货单已变化，请刷新。');
          batch.push({id,...await inspect({kind:'content',text:row.reason})});
        }
        const count=batch.filter(r=>r.level!=='pass').length;
        const message='检查 '+batch.length+' 笔退货，'+count+' 笔建议复核。';
        tx(()=>{
          for(const r of batch)saveReturn.run(r.id,Date.now(),r.level,JSON.stringify(r.findings));
          audit(user,'批量检查',message,count?'review':'pass');
        });
        return send(200,{message});
      }
      if(!post&&['state','report'].includes(action)){
        const report=action==='report';
        const snapshot=state(url.searchParams.get('hours')==='6'?6:24,report);
        if(report)res.setHeader('Content-Disposition','attachment; filename="Revive-'+snapshot.now+'.json"');
        return send(200,snapshot);
      }
      if(post&&action==='policy')return send(200,tx(()=>rules.change(user,input)));
      if(post&&action==='patrol')return send(200,tx(()=>patrol(user)));
      if(post&&action==='check'){
        throttle('check'+ip,45);
        const options=input.ai===true?models.current():{};
        if(input.ai===true&&!aiReady(options))reject(400,'请先在系统设置中启用 AI 复核。');
        const {kind,text,recipient,fields}=input;
        const result=await inspect({kind,text,recipient,fields},options);
        if(auth.current(req)?.id!==user.id)reject(401,'请重新登录。');
        tx(()=>{
          db.prepare('INSERT INTO inspections(at,kind,level,engine,findings) VALUES (?,?,?,?,?)')
            .run(Date.now(),kind,result.level,result.engine,JSON.stringify(result.findings));
          audit(user,kind==='send'?'发送前检查':'内容检查',result.engine,result.level);
        });
        return send(200,result);
      }
      reject(404,'该接口不存在。');
    }catch(error){
      const status=Number.isInteger(error.status)&&error.status>=400&&error.status<500?error.status:500;
      if(status===500)console.error('Revive request failed',error.code||error.name);
      if(endpoint&&status>=400&&status<500) {
        try{audit(null,'请求未通过',endpoint+' · HTTP '+status,'review')}catch{}
      }
      if(!res.headersSent){
        try{send(status,{error:status===500?'操作未完成，请检查服务。':error.message})}
        catch{res.writeHead(500,headers);res.end()}
      }
    }
  });
  server.requestTimeout=20000;
  server.on('close',()=>{clearInterval(timer);db.close()});
  return {server,auth};
}

const direct=process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]);
if(direct && process.argv[2]==='--check'){
  // Short-lived diagnostic. Never use a user's database or configured model.
  const {server}=workspace({interval:0});
  server.listen(0,'127.0.0.1',async()=>{
    try{
      const url='http://127.0.0.1:'+server.address().port;
      const s=await (await fetch(url+'/api/revive/session')).json();
      if(!s.setup||s.user||s.ai)throw new Error('Expected empty local workspace');
      for(const page of ['/revive','/revive/app.css','/revive/app.js']){
        const r=await fetch(url+page);
        if(!r.ok||!(await r.text()).length)throw new Error('Missing '+page);
      }
      console.log('Revive local check OK');
    }finally{server.close()}
  });
}else if(direct) {
  const folder=process.env.REVIVE_DATA||join(homedir(),'.revive-local');
  mkdirSync(folder,{recursive:true,mode:0o700});
  const origin=process.env.REVIVE_ORIGIN||'';
  const {server,auth}=workspace({filename:join(folder,'store.sqlite'),origin,setupFile:origin?join(folder,'setup.key'):'',ai:{
    url:process.env.REVIVE_AI_URL,key:process.env.REVIVE_AI_KEY,model:process.env.REVIVE_AI_MODEL}});
  const port=Number(process.env.REVIVE_PORT||4317);
  server.on('error',error=>{console.error(error.code==='EADDRINUSE'?'Revive 端口被占用，请查看已启动的窗口或调整 REVIVE_PORT。':error.message);process.exitCode=1});
  server.listen(port,'127.0.0.1',()=>{
    console.log('Revive  '+(origin||'http://127.0.0.1:'+server.address().port)+'/revive');
    if(auth.setupKey&&!origin)console.log('首次设置店主，请复制此一次性初始化码到本机页面（不要分享）：\n'+auth.setupKey);
    console.log('数据目录 '+folder+'   Ctrl+C 停止服务');
  });
}
