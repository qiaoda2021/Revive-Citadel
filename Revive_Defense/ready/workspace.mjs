import {once} from 'node:events';
import {lstatSync} from 'node:fs';
import {request} from 'node:http';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {workspace} from '../../Citadel_Workbench/live/server.mjs';
import {protect} from '../defend.mjs';
import {privateDir} from '../onboarding/center/vault.mjs';

export class StartupError extends Error {}

// Probe only our assigned loopback socket. No redirects, DNS or proxy agent,
// even when the user's shell has enabled Node environment proxy support.
export function probe(port,path,headers={},data){
  return new Promise((resolve,reject)=>{
    const body=data===undefined?undefined:Buffer.from(JSON.stringify(data));
    const req=request({host:'127.0.0.1',port,agent:false,path,method:body?'POST':'GET',
      headers:body?{...headers,'content-length':body.length}:headers,
      signal:AbortSignal.timeout(10000)},res=>{
      const parts=[];
      res.on('error',reject);
      res.on('data',chunk=>parts.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(parts)}));
    });
    req.on('error',reject);
    req.end(body);
  });
}

// The guard DB owns a process lock, not application data. A dead process
// releases the lock without the user having to remove or trust a PID file.
function reserve(home){
  const dir=join(resolve(home),'.revive-ready');
  if(process.platform==='win32'&&!/^[a-z]:\\/i.test(dir))throw new StartupError('请使用本机用户目录。');
  privateDir(dir);
  for(const file of ['instance.sqlite','store.sqlite','defense.sqlite','store.sqlite.ai-key']){
    for(const suffix of ['','-journal','-wal','-shm']){
      const info=lstatSync(join(dir,file+suffix),{throwIfNoEntry:false});
      if(info&&(!info.isFile()||info.nlink!==1||
        (process.platform!=='win32'&&(info.uid!==process.getuid()||(info.mode&0o077)))))
        throw new StartupError('数据文件不是私有普通文件。请检查目录权限，不要删除已有数据。');
    }
  }
  const lock=new DatabaseSync(join(dir,'instance.sqlite'));
  try{
    lock.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
  }catch{
    lock.close();
    throw new StartupError('同一账号的工作台已打开或数据目录被占用，请先关闭原窗口。');
  }
  return {dir,unlock:()=>lock.close()};
}

// Local use only. Neither host, proxy headers, AI environment settings nor
// REVIVE_DATA/PORT are inherited from another installation on the machine.
export async function openReady({memory=false,home=homedir()}={}){
  if(!memory&&process.env.CREDENTIALS_DIRECTORY)
    throw new StartupError('请在普通用户终端启动，不使用其他服务的凭据目录。');
  const previous=process.umask(0o077);
  let app,holder,historyFailed=false;
  try{
    try{
      if(!memory)holder=reserve(home);
      const file=name=>memory?':memory:':join(holder.dir,name);
      app=workspace({filename:file('store.sqlite'),ai:{},protectedLocal:true,...(memory?{interval:0}:{})});
      protect(app,{historyFile:file('defense.sqlite'),requireHistory:true,
        onHistoryError(){historyFailed=true}});
    }finally{process.umask(previous)}
    const {server}=app;
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const {port}=server.address();
    const base='http://127.0.0.1:'+port;
    const response=await probe(port,'/api/revive/session');
    const session=JSON.parse(response.bytes);
    if(response.status!==200||response.headers['x-revive-defense']!=='1'||
       session.online!==false||session.user!==null||session.setup!==!!app.auth.setupKey)
      throw new StartupError('未能确认本机工作台和访问防护，已停止。');
    let closing;
    return {base,port,auth:app.auth,close(){return closing??=stop()}};
  }catch(error){
    await stop();
    throw error;
  }
  async function stop(){
    try{
      if(app){
        const {server}=app;
        const closed=new Promise(resolve=>server.close(resolve));
        server.closeAllConnections();
        await closed;
        if(historyFailed)throw new StartupError('防护历史存储异常，部分拦截记录可能未能保存。请检查磁盘空间与数据目录权限，勿删除数据库。');
      }
    }finally{holder?.unlock()}
  }
}
