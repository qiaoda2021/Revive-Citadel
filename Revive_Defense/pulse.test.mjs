import test from 'node:test';
import assert from 'node:assert/strict';
import {createPolicy} from './policy.mjs';
import {protect} from './defend.mjs';
import {probe} from './ready/workspace.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';

function clock(){
  let time=2345.5;
  return {...createPolicy({now:()=>time}),advance:ms=>{time+=ms}};
}

test('近一分钟：秒边界、长空闲、回绕和新进程不保留旧计数',()=>{
  const {admit,readPulse,advance}=clock();
  const series=()=>readPulse().buckets.map(b=>b.received);
  const send=()=>admit('local','read').finish(200);
  send();
  advance(999);
  send();
  advance(9000);
  assert.equal(readPulse().uptimeSeconds,9);
  assert.deepEqual(series(),[0,0,0,0,0,2]);
  advance(1);
  send();
  assert.deepEqual(series(),[0,0,0,0,2,1]);
  advance(49000);
  assert.deepEqual(series(),[2,1,0,0,0,0]);
  advance(1000);
  assert.deepEqual(series(),[1,0,0,0,0,0]);
  send();
  assert.deepEqual(series(),[1,0,0,0,0,1]);
  advance(3600000);
  assert.deepEqual(series(),[0,0,0,0,0,0]);
  send();
  assert.deepEqual(series(),[0,0,0,0,0,1]);
  assert.ok(clock().readPulse().buckets.every(b=>b.received===0));
});

test('接收、完成和拒绝分别计时，过载与出口拒绝的 5xx 同时属于拦截，取消不重复记账',()=>{
  const {admit,readPulse,advance,control}=clock();
  const long=admit('distinct-private-source','read');
  advance(10000);
  const queued=admit('upload','account',true);
  const held=Array.from({length:4},(_,i)=>admit('a'+i,'account'));
  assert.equal(queued.ready().status,503);
  queued.finish(503);
  assert.equal(admit('fifth','account').status,503);
  for(const h of held)h.finish(0);
  assert.equal(readPulse().active,1);
  long.finish(502,'egress');
  long.finish(502,'egress');
  admit('local','read').finish(500);
  admit('local','read').finish(403);
  const snap=readPulse();
  assert.equal(snap.active,0);
  assert.deepEqual(snap.buckets.slice(-2),[
    {received:1,blocked:0,serverErrors:0},
    {received:8,blocked:3,serverErrors:4}
  ]);
  assert.doesNotMatch(JSON.stringify(snap),/distinct-private-source|upload|account|egress/);
  snap.buckets.at(-1).received=0;
  assert.equal(readPulse().buckets.at(-1).received,8);
  // Deliberate 503 load shedding is NOT an upstream failure or a rollback trigger.
  assert.equal(control.snapshot().totals.serverErrors,2);
});

test('准入限流、跨分钟完成以及每个网关独立的非持久化指标',()=>{
  const {admit,readPulse,advance}=clock();
  for(let i=0;i<8;i++)admit('a','account').finish(200);
  assert.equal(admit('a','account').status,429);
  const slow=admit('b','read');
  assert.deepEqual(readPulse().buckets.at(-1),{received:10,blocked:1,serverErrors:0});
  advance(60000);
  assert.equal(readPulse().active,1);
  slow.finish(503);
  assert.deepEqual(readPulse().buckets.at(-1),{received:0,blocked:0,serverErrors:1});
});

test('仅在本地店主响应加入运行数据，不改变分析器的输入或添加控制接口',async t=>{
  const inputs=[];
  const server=createServer((req,res)=>res.end());
  const control=protect({server,auth:{current:()=>({role:'owner',id:1})}},
    {analyze:feed=>{inputs.push(feed);return {}}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(done=>server.close(done)));
  const {port}=server.address();
  const res=await probe(port,'/api/revive/defense?hours=6');
  assert.equal(res.status,200);
  assert.equal(JSON.parse(res.bytes).pulse.active,1);
  assert.equal(inputs.length,1);
  assert.ok(!Object.hasOwn(inputs[0],'pulse'));
  assert.ok(!Object.hasOwn(control.snapshot(),'pulse'));
  assert.equal((await probe(port,'/api/revive/pulse')).status,404);
});
