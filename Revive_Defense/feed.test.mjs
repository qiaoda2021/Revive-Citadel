import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {workspace} from '../Citadel_Workbench/live/server.mjs';
import {protect} from './defend.mjs';
import {createHistory} from './history.mjs';

async function start(t,options){
  const app=workspace({interval:0,ai:{}});
  const control=protect(app,options);
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const base='http://127.0.0.1:'+app.server.address().port;
  t.after(()=>new Promise(done=>{app.server.close(done);app.server.closeAllConnections()}));
  async function call(path,cookie='',input){
    const headers={cookie};
    if(input)Object.assign(headers,{Origin:base,'Content-Type':'application/json'});
    return fetch(base+'/api/revive/'+path,{headers,method:input?'POST':'GET',body:JSON.stringify(input)});
  }
  async function login(owner){
    const res=await call(owner?'setup':'register','',{name:owner?'店主测试':'顾客测试',
      password:randomUUID(),key:owner?app.auth.setupKey:undefined});
    assert.equal(res.status,200);
    return res.headers.get('set-cookie').split(';')[0];
  }
  return {call,login,control};
}

test('实时拦截仅店主可读，区分业务拒绝、历史事件和实时事件，不向客户端返回来源或凭证',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'revive-feed-'));
  const historyFile=join(dir,'test.sqlite');
  const seed=createHistory(historyFile);
  seed.record({at:Date.now()-7*3600000,kind:'rate',group:'write',status:429,version:1});
  seed.close();
  const log=[];
  const {call,login,control}=await start(t,{historyFile,onEvent:e=>log.push(e)});
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.equal((await call('session')).headers.get('X-Revive-Defense'),'1');
  const owner=await login(true),customer=await login(false);
  for(const [cookie,code] of [['',401],[customer,403]]){
    const res=await call('defense?hours=6',cookie);
    assert.equal(res.status,code);
    assert.deepEqual(Object.keys(await res.json()),['error']);
  }
  assert.equal((await call('state',customer)).status,403);
  assert.equal((await (await call('defense?hours=6',owner)).json()).total,0);
  assert.equal((await call('state?hours=12',owner)).status,400);
  const feed=await call('defense',owner);
  assert.equal(feed.status,200);
  assert.equal(feed.headers.get('cache-control'),'no-store');
  const data=await feed.json();
  assert.deepEqual(Object.keys(data).sort(),['counts','hours','latest','now','profile','pulse','total','truncated']);
  // The live counters include this very poll, not the persisted row from seven hours earlier.
  const {pulse}=data;
  assert.deepEqual(Object.keys(pulse).sort(),['active','buckets','seconds','step','uptimeSeconds']);
  assert.equal(pulse.seconds,60);
  assert.equal(pulse.step,10);
  assert.equal(pulse.active,1);
  assert.equal(pulse.buckets.length,6);
  for(const bucket of pulse.buckets)
    assert.deepEqual(Object.keys(bucket).sort(),['blocked','received','serverErrors']);
  const sum=key=>pulse.buckets.reduce((n,b)=>n+b[key],0);
  assert.equal(sum('received'),9);
  assert.equal(sum('blocked'),1);
  assert.equal(sum('serverErrors'),0);
  assert.equal(data.hours,24);
  assert.equal(data.total,2);
  assert.equal(data.counts.request,1);
  assert.equal(data.counts.rate,1);
  assert.equal(data.profile,'normal');
  const {id,...row}=data.latest[0];
  assert.deepEqual(row,log[0]);
  assert.equal(row.status,400);
  assert.equal(JSON.stringify(data).includes(owner),false);
  assert.equal(JSON.stringify(data).includes('127.0.0.1'),false);
  const plan=control.prepare();
  control.approve(plan);
  const recent=await (await call('defense?hours=6',owner)).json();
  assert.equal(recent.profile,'guarded');
  assert.equal(recent.total,1);
  assert.equal(control.snapshot().totals.blocked,1);
  assert.equal((await call('logout',owner,{})).status,200);
  assert.equal((await call('defense',owner)).status,401);
});

test('防御历史存储不可用时，接口不返回虚假零值，工作台和防御继续运行',async t=>{
  const {call,login,control}=await start(t,{historyFile:tmpdir()});
  const owner=await login(true);
  control.approve(control.prepare());
  for(let n=0;n<3;n++)assert.equal((await call('defense',owner)).status,503);
  assert.equal(control.snapshot().profile,'guarded');
  assert.equal(control.snapshot().totals.blocked,0);
  assert.equal((await call('state',owner)).status,200);
  assert.equal((await call('state?hours=12',owner)).status,400);
  assert.equal(control.snapshot().totals.blocked,1);
});
