// Optional companion for an existing operator-owned SSH session.
// Reads one exact ASCII frame from stdin, never starts SSH or accepts a remote URL.
import {request} from 'node:http';
function destination(port,id,revision){
  if(!/^[1-9]\d{3,4}$/.test(port)||+port<1024||+port>65535||
    !/^rv-[0-9a-f]{12}$/.test(id)||!/^\d{1,12}$/.test(revision))throw Error('Invalid destination');
}

export async function receive(port,id,revision,input=process.stdin){
  destination(port,id,revision);
  let frame='';
  for await(const part of input){
    frame+=part;
    if(frame.length>44000)throw Error('Oversize');
  }
  const match=/^REVIVE1 ([a-zA-Z0-9_-]+)\r?\n?$/.exec(frame);
  if(!match)throw Error('Invalid frame');
  const bytes=Buffer.from(match[1],'base64url');
  const envelope=JSON.parse(bytes);
  if(envelope.body?.site?.id!==id||bytes.length>32768||bytes.toString('base64url')!==match[1])
    throw Error('Receipt mismatch');
  await deliver(port,id,revision,bytes);
}

// Check the local wizard before the administrator's shell invokes SSH.
export async function check(port,id,revision,operation){
  destination(port,id,revision);
  if(!['doctor','deploy','verify','withdraw'].includes(operation))throw Error('Invalid operation');
  await deliver(port,id,revision,Buffer.from('{}'),operation);
}

async function deliver(port,id,revision,bytes,operation){
  await new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port:+port,path:'/api/report',method:'POST',agent:false,
      headers:{'content-type':'application/json','content-length':bytes.length,
        'x-revive-site':id,'x-revive-revision':revision,'x-revive-delivery':'1',
        ...(operation?{'x-revive-check':operation}:{})},
      signal:AbortSignal.timeout(5000)},res=>{
        res.resume();
        if(res.statusCode===204)resolve();
        else reject(Error('Local receipt rejected'));
      });
    req.on('error',reject).end(bytes);
  });
}
if(import.meta.main===undefined)throw Error('Node 24 required');
if(import.meta.main){
  const [port,id,revision,...extra]=process.argv.slice(2);
  try{
    if(process.versions.node.split('.')[0]!=='24')throw Error();
    if(extra.length===2&&extra[0]==='--check')await check(port,id,revision,extra[1]);
    else{
      if(extra.length)throw Error();
      await receive(port,id,revision);
      console.log('接入中心已核对本次收据。');
    }
  }catch{
    console.error(extra.length?'请在接入中心核对站点和步骤，使用 Node 24 和当前命令。':
      '请刷新进度并核对服务器状态，必要时手动导入收据，勿重复启用或撤回。');
    process.exitCode=1;
  }
}
