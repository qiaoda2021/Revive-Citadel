// Offline, site-bound operator command. No shell input or remote control API.
import {lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {request} from 'node:https';
import {digest,receipt,release,validateBinding,verifyApproval} from './proof.mjs';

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
      console.log('请将 '+file+' 导入店铺接入中心。');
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
function pass(result){
  if(result?.ok!==true||!result.checks?.length||!result.checks.every(c=>c.passed===true)){
    for(const c of result?.checks||[])if(!c.passed)console.error(c.title+'　'+c.detail);
    throw Error('Check failed');
  }
  return result.checks;
}
export async function operate(action,b,ops,{approval,record=write,probe=verifyIngress}={}){
  const site=validateBinding(b);
  const args={site,source};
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
  if(others.length||!['install','inspect','activate','verify','rollback'].includes(action)){
    console.error('用法 sudo /opt/revive/node connect.mjs install|inspect|activate|verify|rollback');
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
  const approval=['activate','verify'].includes(action)?read('approval.json'):undefined;
  await operate(action,b,await import('./linux/index.mjs'),{approval});
}
if(import.meta.main)main().catch(()=>{
  console.error('操作未完成。请检查站点前提、版本、文件权限及批准有效期，按 linux/README.md 核对服务状态。不要重复提交业务请求。');
  process.exitCode=1;
});
