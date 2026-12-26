import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {request} from 'node:http';
import {workspace} from './server.mjs';
test('HTTPS 代理、首次设置跨重启、公网顾客与店主隔离',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'revive-'));
  const origin='https://store.example',setupFile=join(dir,'setup.key');
  const config={origin,setupFile,filename:join(dir,'shop.sqlite'),interval:0};
  let server;
  async function start(){
    ({server}=workspace(config));
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
  }
  const stop=()=>new Promise(r=>server.close(r));
  t.after(async()=>{if(server?.listening)await stop();rmSync(dir,{recursive:true,force:true})});
  await start();
  const key=readFileSync(setupFile,'utf8').trim();
  const call=(path,status=200,data,extra={})=>new Promise((resolve,reject)=>{
    const headers={host:'store.example','x-real-ip':'192.0.2.20','x-forwarded-proto':'https',origin,'content-type':'application/json',...extra};
    const req=request({host:'127.0.0.1',port:server.address().port,method:data?'POST':'GET',path,headers},res=>{
      let s=''; res.setEncoding('utf8');res.on('data',d=>s+=d);
      res.on('end',()=>{
        try{assert.equal(res.statusCode,status,path);resolve({body:path.startsWith('/api/')?JSON.parse(s):s,cookie:res.headers['set-cookie']?.[0]})}
        catch(e){reject(e)}
      });
    });
    req.on('error',reject);req.end(JSON.stringify(data));
  });
  for(const path of ['/revive','/revive/','/revive.html'])assert.match((await call(path)).body,/revive\/app.js/);
  const api='/api/revive/';
  for(const extra of [{host:'invalid.example'},{'x-real-ip':'bad'},{'x-forwarded-proto':'http'}])await call(api+'session',403,undefined,extra);
  await call(api+'register',403,{},{origin:'https://other.example'});
  const info=await call(api+'session');assert.equal(info.body.online,true);assert.ok(!JSON.stringify(info.body).includes(key));
  const password='private-test-password';
  const guest=await call(api+'register',200,{name:'顾客',role:'owner',password});
  assert.equal(guest.body.user.role,'member');assert.match(guest.cookie,/^__Host-revive=.*; Secure$/);
  await call(api+'state',403,undefined,{cookie:guest.cookie.split(';')[0]});
  await stop();await start();
  const owner=await call(api+'setup',200,{name:'店主',key,password});
  assert.equal(owner.body.user.role,'owner');assert.ok(!existsSync(setupFile));
  await stop();await start();
  assert.equal((await call(api+'session')).body.setup,false);
  await call(api+'state',200,undefined,{cookie:owner.cookie.split(';')[0]});
  await call(api+'state',403,undefined,{cookie:guest.cookie.split(';')[0]});
});
