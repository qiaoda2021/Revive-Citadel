import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {siteAction} from '../sites/lab.mjs';
import {SiteError} from '../sites/contract.mjs';
import {random} from './proof.mjs';
import {center,InputError} from './state.mjs';
import {checkKit} from './kit.mjs';
import {openVault} from './vault.mjs';
import {archive,ArchiveError} from './dna/archive.mjs';
import {BlueprintError} from './dna/blueprint.mjs';

const mime={html:'text/html',css:'text/css',js:'text/javascript'};
const assets=new Map(['index.html','app.css','app.js','dna.js','dna.css'].map(name=>[
  name==='index.html'?'/':'/'+name,{bytes:readFileSync(new URL('./web/'+name,import.meta.url)),
    mime:mime[name.split('.').at(-1)]+'; charset=utf-8'}
]));
const headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Opener-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
};
const lifetime=8*3600000;
for(const [name,type] of [['sites.css','text/css'],['sites.js','text/javascript']]){
  assets.set('/'+name,{bytes:readFileSync(new URL('./web/'+name,import.meta.url)),mime:type+'; charset=utf-8'});
}
async function json(req){
  const length=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(length)||length<=0||length>49152||req.headers['transfer-encoding']||
    req.headers['content-encoding']||!/^application\/json(?:; ?charset=utf-8)?$/i.test(req.headers['content-type']||''))
    throw new InputError('需要小于 48 KB 的 JSON 请求。');
  const parts=[];
  for await(const chunk of req)parts.push(chunk);
  try{return JSON.parse(Buffer.concat(parts).toString())}
  catch{throw new InputError('文件格式无效。')}
}

export async function startCenter(options={}){
  const flow=center(options);
  const dna=archive(options);
  let ticket=random(),session,origin,token,checking;
  const expires=Date.now()+300000;
  let until=0;
  const pending=new Set();
  const state=()=>({...flow.read(),windows:process.platform==='win32',token});
  async function serve(req,res){
    const respond=(status,data)=>res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'})
      .end(JSON.stringify(data));
    const denied=()=>respond(403,{error:'请使用启动器打开接入中心。'});
    if(req.socket.remoteAddress!=='127.0.0.1'||req.headersDistinct.host?.length!==1||
       'http://'+req.headers.host!==origin||
       (req.headers.origin!==undefined&&req.headers.origin!==origin))return denied();
    const path=req.url;
    const post=req.method==='POST';
    const browserRequest=(post?req.headers.origin===origin:req.method==='GET')&&
      (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin');
    const authenticated=()=>session&&Date.now()<until&&req.headers['x-revive-session']===session;
    // A local, stateless lab. It cannot read onboarding state, accept a
    // delivery receipt, resolve a site or activate a service.
    if(path==='/api/sites'){
      if(!post||!browserRequest)return denied();
      if(!authenticated())return respond(401,{error:'请从启动器重新进入。'});
      if(req.headers['x-revive-token']!==token)return denied();
      try{
        const input=await json(req);
        if(!authenticated())return denied();
        return respond(200,siteAction(input));
      }catch(error){
        const expected=error instanceof SiteError||error instanceof InputError;
        return respond(expected?409:500,{error:expected?error.message:'本机清单检查未完成。'});
      }
    }
    if(req.method==='GET'&&assets.has(path)){
      const {bytes,mime}=assets.get(path);
      return res.writeHead(200,{...headers,'Content-Type':mime}).end(bytes);
    }
    if(!['/api/state','/api/action','/api/unlock','/api/kit','/api/guide','/api/approval','/api/report','/api/dna','/api/kit-check'].includes(path))
      return respond(404,{});
    // The local pipe can submit only an authenticated receipt for the exact
    // current step. No browser credentials, credentials in URLs or state responses.
    if(path==='/api/report'){
      const s=flow.read();
      if(!session||Date.now()>=until||!post||req.headers.origin!==undefined||
        req.headers['sec-fetch-site']!==undefined||req.headers['x-revive-delivery']!=='1'||
        s.mode!=='server'||!s.kit?.guided||s.id!==req.headers['x-revive-site']||
        String(s.revision)!==req.headers['x-revive-revision'])return respond(403,{});
      const action=s.step===3?'install':s.step!==6?null:
        s.active&&s.managed?'withdrawn':s.approved&&!s.active?'activate':null;
      if(!action)return respond(409,{});
      try{
        const receipt=JSON.stringify(await json(req));
        const check=req.headers['x-revive-check'];
        if(check!==undefined){
          const allowed=s.step===3?'doctor':s.active?'withdraw':s.managed?'deploy':'verify';
          if(check!==allowed||receipt!=='{}'||(!s.active&&!(Date.now()<s.verifiedUntil))||
            (s.step===6&&!s.active&&!(Date.now()<s.approval?.expires))||
            s.revision!==flow.read().revision)return respond(409,{});
          return res.writeHead(204,headers).end();
        }
        await flow.apply({action,revision:s.revision,receipt});
        return res.writeHead(204,headers).end();
      }catch{return respond(409,{})}
    }
    if(!browserRequest)return denied();
    try{
      if(post&&path==='/api/unlock'){
        const body=await json(req);
        if(!ticket||Date.now()>=expires||body?.ticket!==ticket)return denied();
        ticket=null;
        session=random();token=random();until=Date.now()+lifetime;
        return respond(200,{session});
      }
      if(!authenticated())return respond(401,{error:'请从启动器重新进入。'});
      if(!post&&path==='/api/state')return respond(200,state());
      if(!post&&(path==='/api/kit'||path==='/api/guide'||path==='/api/approval')){
        const current=flow.read();
        if(req.headers['x-revive-site']!==current.id||req.headers['x-revive-revision']!==String(current.revision))
          return respond(409,{error:'站点或进度已变化，请刷新核对后再下载。'});
        const file=flow.file(path.slice(5));
        if(!file)return respond(404,{});
        return res.writeHead(200,{...headers,'Content-Type':'application/octet-stream',
          'Content-Disposition':'attachment; filename="'+file.name+'"'}).end(file.bytes);
      }
      if(!post||!['/api/action','/api/dna','/api/kit-check'].includes(path)||req.headers['x-revive-token']!==token)return denied();
      const data=await json(req);
      if(path==='/api/kit-check'){
        if(!authenticated())return denied();
        if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length)
          throw new InputError('本机检查无需填写任何参数。');
        const current=flow.read();
        if(current.step!==1)throw new InputError('请在添加店铺前进行本机检查。');
        // Concurrent tabs share a single run. Never use a preflight result to
        // authorize a subsequent action or bypass any actual build checks.
        checking??=checkKit().finally(()=>{checking=undefined});
        const result=await checking;
        if(!authenticated())return denied();
        if(flow.read().revision!==current.revision)throw new InputError('接入进度已变化，请刷新页面。');
        return respond(200,result);
      }
      if(path==='/api/dna'){
        if(Date.now()>=until)return denied();
        return respond(200,dna.apply(data));
      }
      await flow.apply(data);
      return respond(200,{state:state()});
    }catch(error){
      if(path==='/api/kit-check'){
        const rejected=error instanceof InputError;
        return respond(rejected?409:500,{error:rejected?error.message:'无法完成本机检查，请保留启动器窗口并重试。'});
      }
      if(path==='/api/dna'){
        const expected=error instanceof ArchiveError||error instanceof BlueprintError||error instanceof InputError;
        return respond(expected?409:500,{error:expected?error.message:'无法读取或保存档案，请检查本机存储后重试。'});
      }
      if(path==='/api/unlock')return respond(400,{error:'请使用本次启动器提供的完整链接。'});
      const rejected=error instanceof InputError;
      return respond(rejected?409:500,{error:rejected?error.message:
        '操作未完成。请检查本机环境、文件权限与版本，再刷新核对进度。',state:state()});
    }
  }
  const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},(req,res)=>{
    const task=serve(req,res).catch(()=>res.destroy()).finally(()=>pending.delete(task));
    pending.add(task);
  });
  server.on('checkContinue',(_,res)=>res.writeHead(417,headers).end());
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  let closing;
  return {url:origin+'/#'+ticket,origin,close(){
    return closing??=(async()=>{
      const stopped=new Promise(resolve=>server.close(resolve));
      server.closeAllConnections();
      await stopped;
      await Promise.allSettled(pending);
      dna.close();
      await flow.close();
    })();
  }};
}

async function main(){
  process.umask(0o077);
  if(process.versions.node.split('.')[0]!=='24')throw Error('Node 24 required');
  const app=await startCenter({storage:openVault()});
  console.log('Revive 店铺接入中心已在本机启动。请保留窗口，按 Ctrl+C 退出。');
  console.log('此链接仅供本人使用，五分钟内可打开一次。请勿分享或截图。');
  console.log(app.url);
  if(process.platform==='win32'&&process.argv[2]==='--open'){
    const child=spawn(join(process.env.SystemRoot,'explorer.exe'),[app.url],
      {windowsHide:true,stdio:'ignore',detached:true});
    child.on('error',()=>console.log('请在本机浏览器打开上方链接。'));
    child.unref();
  }
  const stop=()=>app.close().catch(()=>{process.exitCode=1});
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  setTimeout(stop,lifetime+300000).unref();
}
if(import.meta.main)main().catch(()=>{
  console.error('接入中心无法启动。请使用普通用户、Node 24，并关闭已打开的接入中心窗口。');
  process.exitCode=1;
});
