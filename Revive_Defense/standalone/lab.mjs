import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';

// Child and parent use a one-time private IPC handoff. No credentials in
// argv, the filesystem or the environment. Cookie names are unique per lab.
async function launch(file,initial){
  const child=fork(new URL(file,import.meta.url),[],{
    execArgv:[],stdio:['ignore','ignore','ignore','ipc'],
    env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}
  });
  const exited=once(child,'exit');
  const available=()=>child.connected&&child.exitCode===null&&child.signalCode===null;
  async function close(){
    if(available())child.disconnect();
    const timer=setTimeout(()=>child.kill(),3000).unref();
    try{await exited}finally{clearTimeout(timer)}
  }
  try{
    const signal=AbortSignal.timeout(10000);
    const ready=Promise.race([
      once(child,'message',{signal}).then(([ready])=>ready),
      exited.then(()=>{throw Error('Worker stopped during startup')})
    ]);
    if(initial)child.send(initial);
    return {child,ready:await ready,available,close};
  }catch(error){await close();throw error}
}

export async function startStore(){
  const {child,ready:{port,secret,setup},available,close}=await launch('./store-fixture.mjs');
  const cookieName='revive_lab_'+randomBytes(8).toString('hex');
  return {pair:{port,secret,cookieName,available},setup,pid:child.pid,close,
    watch(fn){
      if(!available()){fn();return ()=>{}}
      child.once('disconnect',fn);
      return ()=>child.off('disconnect',fn);
    }};
}

async function startProxy(store,options){
  const {available:storeAvailable,...pair}=store.pair;
  if(!storeAvailable())throw Error('Shop not running');
  const {child,ready,close,available}=await launch('./agent-process.mjs',{pair,options});
  const unwatch=store.watch(()=>{if(available())child.send({command:'offline'},error=>{if(error)child.kill()})});
  child.once('disconnect',unwatch);
  let sequence=0;
  async function command(command){
    if(!available())throw Error('Agent not running');
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      const fail=()=>done({id,error:true});
      function done(reply){
        if(reply.id!==id)return;
        clearTimeout(timer);
        child.off('message',done);
        child.off('disconnect',fail);
        if(reply.error)reject(Error('Command not completed'));
        else resolve(reply.result);
      }
      const timer=setTimeout(fail,4000);
      child.on('message',done);
      child.once('disconnect',fail);
      child.send({id,command},error=>{if(error)fail()});
    });
  }
  return {url:ready.url,pid:child.pid,command,close};
}

export async function startLab(){
  const folder=mkdtempSync(join(tmpdir(),'revive-isolated-'));
  const historyFile=join(folder,'defense.sqlite');
  let agent,store;
  async function close(){
    await Promise.allSettled([agent?.close(),store?.close()]);
    for(const suffix of ['','-wal','-shm','-journal'])rmSync(historyFile+suffix,{force:true});
    rmdirSync(folder);
  }
  try{
    store=await startStore();
    agent=await startProxy(store,{historyFile});
  }
  catch(error){await close();throw error}
  return {store,get agent(){return agent},close,async restart(){
    const port=Number(new URL(agent.url).port);
    await agent.close();
    agent=await startProxy(store,{historyFile,port});
  }};
}

async function lab(){
  const instance=await startLab();
  const {store}=instance;
  try{
    const execute=command=>instance.agent.command(command);
    const terminal=Boolean(process.stdin.isTTY&&process.stdout.isTTY);
    const identity=()=>console.log('Revive 本地验证 · 代理进程 '+instance.agent.pid+' · 店铺进程 '+store.pid);
    identity();
    console.log(instance.agent.url+'/revive#traffic');
    console.log('本机内存店铺，请用独立浏览器配置和虚构账号。退出本程序后清空本次数据。');
    console.log('status 查看计数   audit 查看脱敏记录   restart 仅重启代理   quit 退出');
    if(terminal)console.log('key 查看本次店主初始化码   test 演练   approve 临时加严   undo 撤回');
    const input=createInterface({input:process.stdin,terminal,historySize:0,output:process.stdout});
    input.once('SIGINT',()=>input.close());
    process.once('SIGTERM',()=>input.close());
    let proposal;
    for await(const raw of input){
      const line=raw.trim();
      if(line==='quit')break;
      try{
        if(line==='status'||line==='audit')console.log(JSON.stringify(await execute(line)));
        else if(line==='restart'){proposal=null;await instance.restart();identity()}
        else if(terminal&&line==='key')console.log(store.setup);
        else if(terminal&&line==='test'){
          proposal=await execute('test');
          console.log('本次演练 '+proposal.checks.filter(c=>c.ok).length+'/'+proposal.checks.length+' 项通过，60 秒内可批准。');
        }else if(terminal&&line==='approve'&&proposal){
          await execute('approve '+proposal.approval);proposal=null;
          console.log('已临时加严，最长 10 分钟。');
        }else if(terminal&&line==='undo'){
          await execute('undo '+(await execute('status')).version);
          console.log('已恢复标准防护。');
        }else console.log('请输入可用命令。');
      }catch{console.log('命令未执行，请检查当前策略或重新演练。')}
    }
  }finally{
    await instance.close();
  }
}
if(import.meta.main)await lab();
