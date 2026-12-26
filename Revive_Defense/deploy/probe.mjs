// Health check with a guest session. A health check never creates accounts,
// submits a transaction or prints application data.
import {request} from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createConnection} from 'node:net';
import {join} from 'node:path';

const sha=b=>createHash('sha256').update(b).digest('hex');
const port=Number(process.argv[2]||4317);
const guarded=process.argv[3]!=='original';
const requireOK=value=>{if(!value)throw Error('Health check did not pass')};
const dir=process.env.RUNTIME_DIRECTORY||'/run/revive-defense-control';
async function control(command){
  const s=createConnection(join(dir,'policy.sock'));
  s.setTimeout(2000,()=>s.destroy(new Error('Control timeout')));
  s.end(command);
  let result='';
  for await(const chunk of s)result+=chunk;
  const reply=JSON.parse(result);
  requireOK(reply.ok);
  return reply.result;
}
function get(path){
  return new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port,path,method:'GET',agent:false,timeout:2500,
      headers:{host:'39.109.58.35','x-real-ip':'127.0.0.1','x-forwarded-proto':'https'}},res=>{
      const chunks=[];
      res.on('data',part=>chunks.push(part));
      res.on('end',()=>res.statusCode===200?resolve(Buffer.concat(chunks)):reject(Error('Unexpected status')));
      res.on('error',reject);
    });
    req.on('timeout',()=>req.destroy(Error('Timeout')));
    req.on('error',reject);
    req.end();
  });
}
try {
  requireOK(Number.isInteger(port)&&port>0&&port<65536);
  const before=guarded?await control('status'):null;
  for(const [path,file] of [['/revive','index.html'],['/revive/app.js','app.js'],['/revive/app.css','app.css']]){
    requireOK(sha(await get(path))===sha(readFileSync('/opt/revive/app/'+file)));
  }
  const session=JSON.parse(await get('/api/revive/session'));
  requireOK(session.online===true&&session.user===null);
  const shop=JSON.parse(await get('/api/revive/shop'));
  requireOK(Array.isArray(shop.products)&&['orders','customers','favorites'].every(k=>Array.isArray(shop[k])&&!shop[k].length));
  if(guarded){
    const after=await control('status');
    requireOK(after.totals.completed>=before.totals.completed+5&&after.totals.serverErrors===before.totals.serverErrors);
    if(process.argv[3]==='trial'){
      const proposal=await control('test');
      requireOK(proposal.checks.every(c=>c.ok));
      const v=await control('approve '+proposal.approval);
      requireOK(v.profile==='guarded');
      requireOK((await control('undo '+v.version)).profile==='normal');
      console.log('Isolated policy rehearsal and rollback OK');
    }
    console.log('Defense processed page, assets, session and guest storefront OK');
  }else console.log('Original workspace healthy');
}catch{
  console.error('Revive health check failed');
  process.exitCode=1;
}
