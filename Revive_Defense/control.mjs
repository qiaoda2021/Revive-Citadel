import {createConnection,createServer} from 'node:net';
import {statSync} from 'node:fs';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';

const path='/run/revive-defense-control/policy.sock';

export function controls(policy){
  let plan,ref;
  return command=>{
    const state=policy.snapshot();
    if(command==='status'){
      const {events,...summary}=state;
      return summary;
    }
    if(command==='audit')return state.events;
    if(command==='test'){
      plan=policy.prepare();
      ref=randomUUID();
      return {approval:ref,base:plan.base,checks:plan.checks,expiresInSeconds:60};
    }
    if(plan&&command==='approve '+ref){
      const version=policy.approve(plan);
      plan=ref=undefined;
      return {version,profile:'guarded'};
    }
    if(command==='undo '+state.version){
      policy.undo(state.version);
      return {version:policy.snapshot().version,profile:'normal'};
    }
    throw Error('Unknown or expired command');
  };
}

export async function localControl(dir,policy){
  const st=statSync(dir);
  if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('Private runtime directory required');
  const apply=controls(policy);
  const listener=createServer({allowHalfOpen:true},socket=>{
    socket.on('error',()=>socket.destroy());
    socket.setTimeout(2500,()=>socket.destroy());
    let command='';
    socket.setEncoding('utf8');
    socket.on('data',part=>{
      if(command.length+part.length>96)return socket.destroy();
      command+=part;
    });
    socket.on('end',()=>{
      if(socket.destroyed)return;
      try{socket.end(JSON.stringify({ok:true,result:apply(command)})+'\n')}
      catch{socket.end('{"ok":false}\n')}
    });
  });
  listener.maxConnections=4;
  listener.listen(join(dir,'policy.sock'));
  await once(listener,'listening');
  return listener;
}

if(import.meta.main){
  try{
    const command=process.argv.slice(2).join(' ');
    if(!/^(status|audit|test|approve [0-9a-f-]{36}|undo [1-9]\d*)$/.test(command))throw Error();
    const socket=createConnection(path);
    socket.setTimeout(3000,()=>socket.destroy(new Error('timeout')));
    socket.end(command);
    let raw='';
    for await(const part of socket){
      raw+=part;
      if(raw.length>65536){socket.destroy();throw Error()}
    }
    const reply=JSON.parse(raw);
    if(reply.ok!==true)throw Error();
    console.log(JSON.stringify(reply.result));
  }catch{
    console.error('Control unavailable, invalid command or expired approval.');
    process.exitCode=1;
  }
}
