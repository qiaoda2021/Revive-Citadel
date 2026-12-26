// Loaded by the store only. No changes to the business database or model configuration.
import {DatabaseSync} from 'node:sqlite';
import {deepSeekReview} from '../advisor/index.mjs';

// Reuse the store's own decryption and model rules without a second writer.
// The single encrypted row lives in a temporary in-memory settings table.
export function readModel(settings,filename,environment){
  const source=new DatabaseSync(filename,{readOnly:true});
  const temp=new DatabaseSync(':memory:');
  try{
    const row=source.prepare('SELECT revision,model,enabled,secret FROM ai_settings WHERE id=1').get();
    if(!row)throw Error('Model settings unavailable');
    const access=settings(temp,filename,environment);
    temp.prepare('UPDATE ai_settings SET revision=?,model=?,enabled=?,secret=? WHERE id=1')
      .run(row.revision,row.model,row.enabled,row.secret);
    return access.enabled()?access.current():{};
  }finally{
    temp.close();
    source.close();
  }
}

export function storeReview(modelSettings,send=globalThis.fetch){
  const deny=res=>res.writeHead(403,{'Cache-Control':'no-store',Connection:'close'}).end();
  return async(req,res,auth)=>{
    const owner=()=>{const user=auth.current(req);return user?.role==='owner'&&String(user.id)===req.headers['x-revive-user']};
    if(!owner())return deny(res);
    const parts=[];
    let length=0;
    for await(const part of req){
      if((length+=part.length)>512)return deny(res);
      parts.push(part);
    }
    const summary=JSON.parse(Buffer.concat(parts).toString());
    const choose=deepSeekReview(async body=>{
      if(!owner())throw Error('Session expired');
      const {model,url,key}=modelSettings();
      if(url!=='https://api.deepseek.com/chat/completions'||!['deepseek-flash','deepseek-v4-pro'].includes(model)||
          typeof key!=='string'||!key.trim()||/[\x00-\x1f\x7f]/.test(key))throw Error('Model disabled');
      const response=await send(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
        body:JSON.stringify({...body,model})});
      if(!response.ok||!response.body){
        await response.body?.cancel();
        throw Error('Model unavailable');
      }
      const chunks=[];
      let size=0;
      for await(const part of response.body){
        if((size+=part.length)>32768)throw Error('Reply too long');
        chunks.push(part);
      }
      return JSON.parse(Buffer.concat(chunks).toString());
    });
    const answer=await choose(summary);
    if(!owner()||!answer||Object.keys(answer).length!==1||
       !['access','browse','load','retry','limits','shared','format','entry'].includes(answer.choice))return deny(res);
    res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json'}).end(JSON.stringify({choice:answer.choice}));
  };
}
