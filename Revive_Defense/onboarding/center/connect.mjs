// Offline, site-bound operator command. No shell input or remote control API.
import {lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {request} from 'node:https';
import {digest,receipt,release,validateBinding,verifyApproval,managedScope} from './proof.mjs';

const root=import.meta.dirname;
const source=join(root,'runtime');
function read(name){
  const file=join(root,name);
  const st=lstatSync(file);
  if(!st.isFile()||st.nlink!==1||st.uid!==0||st.size>32768||(st.mode&0o022))throw Error('Invalid operator file');
  return JSON.parse(readFileSync(file,'utf8'));
}
function write(name,value){
  // Never follow symlinks or replace an earlier receipt on a retry.
  const data=JSON.stringify(value);
  for(let n=0;n<100;n++){
    const file=name+(n?'-'+n:'')+'.json';
    try{
      writeFileSync(join(root,file),data,{mode:0o600,flag:'wx',flush:true});
      console.error('本站收据已保存在 '+file+'，可在接入中心导入。');
      return;
    }catch(e){if(e.code!=='EEXIST')throw e}
  }
  throw Error('Receipt directory occupied');
}

// Only the local ingress, with the registered DNS name as TLS identity.
// A 200 from an older, unrelated Revive process does not prove cutover.
export function verifyIngress(site,send=request){
  const servername=new URL(site.origin).hostname;
  return new Promise((resolve,reject)=>{
    const req=send({host:'127.0.0.1',port:443,servername,agent:false,
      path:'/api/revive/session',method:'GET',headers:{Host:servername,Accept:'application/json'},
      rejectUnauthorized:true,signal:AbortSignal.timeout(8000)},async res=>{
      try{
        const h=res.headers;
        if(res.socket.authorized!==true||res.statusCode!==200||h['x-revive-site']!==site.id||
          h['x-revive-defense']!=='1'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type'])||
          !/^no-store$/i.test(h['cache-control'])||h['set-cookie']!==undefined)throw Error();
        const parts=[];
        let length=0;
        for await(const part of res){
          if((length+=part.length)>8192)throw Error();
          parts.push(part);
        }
        const data=JSON.parse(Buffer.concat(parts).toString());
        if(Object.keys(data).length!==4||data.online!==true||data.setup!==false||data.user!==null||data.ai!==false)throw Error();
        resolve({title:'本机 HTTPS 入口',detail:'证书、站点标识、防护标记和访客会话均已核对。',passed:true});
      }catch{
        res.destroy();
        reject(Error('HTTPS verification failed'));
      }
    });
    req.on('error',reject);
    req.end();
  });
}
class RevokedApproval extends Error {}
function pass(result){
  if(result?.revoked)throw new RevokedApproval();
  if(result?.ok!==true||!result.checks?.length||!result.checks.every(c=>c.passed===true)){
    for(const c of result?.checks||[])if(!c.passed)console.error(c.title+'　'+c.detail);
    throw Error('Check failed');
  }
  return result.checks;
}
function requireConfirmation(site,confirmation){
  if(confirmation!=='--confirm-'+site.id)throw Error('Operator confirmation required');
}
export async function operate(action,b,ops,{approval,record=write,probe=verifyIngress,confirmation}={}){
  const site=validateBinding(b);
  const args={site,source};
  if(action==='doctor'){
    const deps=ops.dependencies(site);
    pass({ok:deps.every(c=>c.passed),checks:deps});
    const checks=[...deps,...pass(await ops.doctor(args))];
    for(const check of checks)console.error(check.title+'　'+check.detail);
    record('ready',receipt(b,'ready',checks));
    return;
  }
  if(action==='withdraw'){
    requireConfirmation(site,confirmation);
    // No stop until the maintenance route has actually been observed over HTTPS.
    await ops.pauseIngress(site);
    const result=await ops.rollback({...args,managed:true});
    const checks=pass(result);
    if(!Number.isSafeInteger(result.revokedGeneration))throw Error('Missing withdrawal generation');
    console.error('已验证维护入口，已解除本站双服务。撤回轮次为 '+result.revokedGeneration+'，请与本机收据核对。');
    record('withdrawn',receipt(b,'withdrawn',checks,null,Date.now(),result.revokedGeneration));
    return;
  }
  if(action==='deploy'){
    requireConfirmation(site,confirmation);
    verifyApproval(b,approval,Date.now(),managedScope);
    args.generation=approval.body.generation;
    ops.checkIngress(site);
    pass(await ops.install(args));
    verifyApproval(b,approval,Date.now(),managedScope);
    const activation=await ops.activate({...args,persist:true});
    pass(activation);
    let proof;
    try{
      const checks=pass(await ops.inspect({...args,active:true}));
      verifyApproval(b,approval,Date.now(),managedScope);
      await ops.switchIngress(site,async()=>{
        const live=await probe(site);
        proof=receipt(b,'active',[...checks,live],approval);
      });
      if(!proof)throw Error('Missing HTTPS result');
    }catch(error){
      // Never stop a pre-existing pair, or one that might still serve traffic.
      if(activation.started){
        const cleanup=await ops.rollback({...args,failedStart:true});
        console.error(cleanup.ok?'已确认维护并解除本次新注册的双服务。':
          '未能安全解除本次服务，请核对入口与两项服务，禁止启动旧写入者。');
      }
      throw error;
    }
    console.error('已通过本站 HTTPS 检查。请从店铺域名登录并核对顾客访问。');
    record('active',proof);
    return;
  }
  if(action==='rollback'){
    const result=await ops.rollback(args);
    if(result?.ok!==true)throw Error('Rollback incomplete');
    console.log('已解除本站代理单元。原店铺服务、网站入口和数据库请按交接记录核对。');
    return;
  }
  if(action==='inspect'){
    for(const check of pass(await ops.inspect(args)))console.log(check.title+'　'+check.detail);
    return;
  }
  if(action==='install'){
    pass(await ops.install(args));
    const checks=pass(await ops.inspect(args));
    record('receipt',receipt(b,'install',checks));
    return;
  }
  verifyApproval(b,approval);
  if(approval.body.generation!==undefined)args.generation=approval.body.generation;
  if(action==='activate'){
    pass(await ops.activate({...args,persist:true}));
    console.log('独立服务启动检查通过。请按 linux/README.md 排空旧路由，仅在对应 HTTPS 虚拟主机替换 Revive 路由。');
    console.log('include /opt/revive-sites/'+site.id+'/nginx.conf;');
    console.log('检查并平滑重载 Nginx 后运行 sudo /opt/revive/node connect.mjs verify。');
    return;
  }
  if(action!=='verify')throw Error('Unknown operation');
  const checks=[...pass(await ops.inspect({...args,active:true}))];
  checks.push(await probe(site));
  record('active',receipt(b,'active',checks,approval));
}
async function main(){
  process.umask(0o077);
  const [action,...others]=process.argv.slice(2);
  const managed=['deploy','withdraw'].includes(action);
  const confirmation=managed?others.shift():undefined;
  const report=others.length===1&&others[0]==='--report'&&
    ['doctor','install','deploy','verify','withdraw'].includes(action);
  if((others.length&&!report)||!['doctor','maintenance','inspect','install','activate','deploy','verify','withdraw','rollback'].includes(action)){
    console.error('用法 sudo /opt/revive/node connect.mjs doctor|maintenance|inspect|install|activate|deploy|verify|withdraw|rollback');
    process.exitCode=2;
    return;
  }
  const st=lstatSync(root);
  if(process.platform!=='linux'||process.getuid()!==0||!st.isDirectory()||st.uid!==0||(st.mode&0o077)||
     process.versions.node.split('.')[0]!=='24'){
    console.error('请使用 Linux、Node 24 及 root 独占的安装目录，先按文档核验安装包摘要。');
    process.exitCode=1;
    return;
  }
  if(digest(readFileSync(join(source,'SHA256SUMS')))!==release)throw Error('Wrong release');
  const b=read('binding.json');
  validateBinding(b);
  const ops=await import('./linux/index.mjs');
  if(action==='maintenance'){
    process.stdout.write(ops.maintenance(b.site));
    return;
  }
  if(managed)requireConfirmation(b.site,confirmation);
  const approval=['activate','verify','deploy'].includes(action)?read('approval.json'):undefined;
  const record=report?(name,value)=>{
    // Also retain a local receipt in case transport fails after the operation.
    write(name,value);
    process.stdout.write('REVIVE1 '+Buffer.from(JSON.stringify(value)).toString('base64url')+'\n');
  }:write;
  const {system}=await import('./linux/system.mjs');
  const unlock=system.directoryLock(root);
  let releaseOperation;
  try{
    // Also serialize separate copies of a kit across the entire transaction.
    if(!['doctor','inspect'].includes(action))releaseOperation=system.directoryLock('/opt/revive');
    await operate(action,b,ops,{approval,record,confirmation});
  }finally{releaseOperation?.();unlock()}
}
if(import.meta.main)main().catch(error=>{
  if(error instanceof RevokedApproval){
    console.error('批准轮次已失效，请核对撤回收据并重新批准。');
    process.exitCode=3;
    return;
  }
  if(['deploy','withdraw'].includes(process.argv[2]))
    console.error('请先核对 --confirm-站点编号、本站入口文件、Nginx 状态及服务状态。验证不通过时请保留维护入口，避免同时启动两个写入者。');
  console.error('操作未完成。请检查站点前提、版本、文件权限及批准有效期，按 linux/README.md 核对服务状态。不要重复提交业务请求。');
  process.exitCode=1;
});
