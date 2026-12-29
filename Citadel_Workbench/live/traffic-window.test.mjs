import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {workspace} from './server.mjs';

const hour=3600000;
const now=Date.parse('2026-12-29T00:05:40.123Z');

for(const hours of [6,24])test(hours+' 小时流量图、明细和完整报告共用左闭右开区间',async t=>{
  t.mock.method(Date,'now',()=>now);
  const dir=await mkdtemp(join(tmpdir(),'revive-window-'));
  const filename=join(dir,'store.sqlite');
  const {server,auth}=workspace({filename,interval:0});
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const api=origin+'/api/revive/';
  const setup=await fetch(api+'setup',{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({key:auth.setupKey,name:'演练店主',password:randomUUID()})});
  assert.equal(setup.status,200);
  await setup.json();
  const cookie=setup.headers.get('set-cookie').split(';')[0];
  const start=now-hours*hour;
  for(const extra of [0,101]){
    const inside=[
      {at:start,endpoint:'shop',status:200},
      {at:start+hour-1,endpoint:'login',status:403},
      {at:start+hour,endpoint:'order',status:429},
      ...Array.from({length:extra},(_,i)=>({at:start+hour+1+i,endpoint:'shop',status:200})),
      {at:now-1,endpoint:'login',status:401}
    ];
    const db=new DatabaseSync(filename);
    try{
      db.exec('DELETE FROM traffic');
      const add=db.prepare('INSERT INTO traffic(at,endpoint,status) VALUES(?,?,?)');
      add.run(start-1,'login',401);
      for(const row of inside)add.run(row.at,row.endpoint,row.status);
      add.run(now,'login',401);
      add.run(now+1,'shop',200);
    }finally{db.close()}

    const trend=Array.from({length:hours},(_,i)=>({at:start+i*hour,n:0,denied:0}));
    Object.assign(trend[0],{n:2,denied:1});
    Object.assign(trend[1],{n:1+extra,denied:1});
    Object.assign(trend.at(-1),{n:1,denied:1});
    const newest=inside.toReversed();
    for(const path of ['state','report']){
      const res=await fetch(api+path+'?hours='+hours,{headers:{cookie}});
      assert.equal(res.status,200);
      if(path==='report')assert.equal(res.headers.get('content-disposition'),'attachment; filename="Revive-'+now+'.json"');
      const data=await res.json();
      assert.equal(data.now,now);
      assert.equal(data.hours,hours);
      assert.deepEqual(data.trend,trend);
      assert.deepEqual(data.traffic,path==='report'?newest:newest.slice(0,100));
    }
  }
});
