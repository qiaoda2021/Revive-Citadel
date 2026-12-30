import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {guestServer} from './showcase/server.mjs';

import http from 'node:http';

function request(url,{body,...options}){
  return new Promise((resolve,reject)=>{
    http.request(url,options,res=>{
      let text='';
      res.setEncoding('utf8').on('data',s=>text+=s).on('end',()=>resolve({status:res.statusCode,json:()=>JSON.parse(text)}));
    }).on('error',reject).end(body);
  });
}

async function setup(t,options={}){
  const origin='https://demo.example.test';
  const app=guestServer({origin,...options});
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  t.after(()=>app.close());
  const url='http://127.0.0.1:'+app.server.address().port+'/revive/demo/';
  const call=async(action,revision,key,expected=200,extra={},headers={})=>{
    const response=await request(url+'session',{method:'POST',headers:{host:'demo.example.test',
      origin,'Content-Type':'application/json','X-Demo':'1',
      ...(key?{'X-Demo-Session':key}:{}),...headers},body:JSON.stringify({action,revision,...extra})});
    assert.equal(response.status,expected,action);
    return response.json();
  };
  return {call,url};
}
test('体验仅开放固定样例，拒绝真实安装、跨站操作与陌生会话',async t=>{
  const {call,url}=await setup(t);
  await call('add',0,null,403,{},{origin:'https://other.example.test'});
  await call('add',0,null,400,{mode:'server'});
  await call('state',0,'unknown',401);
  const {key,state}=await call('add',0);
  assert.equal(state.mode,'demo');
  assert.equal(state.name,'纸鹤文具店');
  assert.equal(state.revision,1);
  for(const action of ['build','withdrawn','renew','approveIngress','reset'])await call(action,1,key,400);
  await call('verify',1,key,400,{receipt:'{}'});
  await call('trial',1,key,409);
  assert.equal((await call('state',0,key)).state.revision,1);
  assert.equal((await request(url+'api/kit',{headers:{host:'demo.example.test'}})).status,404);
  assert.equal((await fetch(url)).status,403);
});
test('独立店铺、拦截、调价后退货、单次交易与会话回收',async t=>{
  let clock=0;
  const {call}=await setup(t,{now:()=>clock,limit:2,capacity:1});
  const a=await call('add',0),b=await call('add',0);
  assert.notEqual(a.key,b.key);
  await call('add',0,null,503);
  await call('verify',1,a.key);
  await call('verify',1,b.key);
  await call('install',2,a.key);
  await call('install',2,b.key,503);
  await call('check',3,a.key);
  await call('approve',4,a.key,409);
  assert.equal((await call('observe',4,a.key)).state.dna.ok,true);
  await call('approve',5,a.key);
  assert.equal((await call('activate',6,a.key)).state.events.blocked,1);
  const result=await call('trial',7,a.key);
  assert.equal(result.state.trial.ok,true);
  assert.equal(result.state.trial.paidCents,2500);
  assert.equal(result.state.trial.currentCents,3000);
  assert.deepEqual(result.state.trial.stock,[3,2,3]);
  await call('trial',7,a.key,409);
  await call('trial',8,a.key,409);
  assert.equal((await call('state',0,b.key)).state.trial,undefined);
  await call('end',8,a.key);
  await call('state',0,a.key,401);
  await call('install',2,b.key);
  clock=600001;
  await call('state',0,b.key,401);
});
