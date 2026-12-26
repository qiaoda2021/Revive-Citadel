import test from 'node:test';
import assert from 'node:assert/strict';
import {createPolicy} from './policy.mjs';

function scenario(options){
  let time=0;
  const {admit,control}=createPolicy({...options,now:()=>time});
  const send=(peer='a',group='read',status=200,reason)=>{
    const decision=admit(peer,group);
    decision.finish?.(status,reason);
    return decision;
  };
  return {admit,control,send,advance:ms=>{time+=ms}};
}

test('按来源和请求类型独立限流，空闲后补充额度，客户端记录过期回收',()=>{
  const {control,send,advance}=scenario();
  for(let i=0;i<8;i++)assert.ok(send('a','account').finish);
  assert.deepEqual(send('a','account'),{status:429,retry:4});
  assert.ok(send('b','account').finish);
  assert.ok(send('a','read').finish);
  advance(4000);
  assert.ok(send('a','account').finish);
  assert.equal(control.snapshot().peers,2);
  advance(180000);
  assert.equal(control.snapshot().peers,0);
});

test('短时拒绝只冷却同一来源同一类，旧拒绝不累积，冷却不会因重试延长',()=>{
  const {control,advance,send}=scenario();
  for(let i=0;i<4;i++)send('a','review',403);
  advance(31000);
  for(let i=0;i<5;i++)assert.ok(send('a','review',403).finish);
  assert.deepEqual(send('a','review'),{status:429,retry:30});
  assert.ok(send('b','review').finish);
  assert.ok(send('a','asset').finish);
  advance(29999);
  assert.equal(send('a','review').retry,1);
  advance(1);
  assert.ok(send('a','review').finish);
  assert.equal(control.snapshot().totals.alerts,1);
});

test('限额保护包括并发和来源上限，释放幂等，满载不会逐出活跃项',()=>{
  const {admit,control,advance}=scenario();
  const hold=Array.from({length:16},()=>admit('a','read'));
  assert.equal(admit('a','read').status,429);
  const pending=Array.from({length:4},(_,i)=>admit('user'+i,'account'));
  assert.equal(admit('b','account').status,503);
  for(const lease of [...hold,...pending]){lease.finish(0);lease.finish(200)}
  assert.equal(control.snapshot().totals.aborted,20);
  assert.equal(control.snapshot().active,0);
  for(let i=5;i<4096;i++)admit('other'+i,'read').finish(200);
  assert.equal(admit('overflow','read').status,503);
  assert.equal(control.snapshot().peers,4096);
  const live=admit('a','read');
  advance(200000);
  assert.equal(control.snapshot().peers,1);
  live.finish(200);
});

test('加严需先本机演练并显式批准，跳过、替换、过期或重复批准均无效',()=>{
  const {control:c,advance,send}=scenario();
  assert.throws(()=>c.approve());
  const draft=c.prepare();
  assert.ok(draft.checks.every(x=>x.ok));
  assert.throws(()=>c.approve({...draft}));
  advance(60000);
  assert.throws(()=>c.approve(draft));
  const version=c.approve(c.prepare());
  assert.throws(()=>c.approve(draft));
  assert.throws(()=>c.undo(version-1));
  assert.equal(c.snapshot().profile,'guarded');
  for(let i=0;i<5;i++)assert.ok(send('a','account').finish);
  assert.equal(send('a','account').status,429);
  c.undo(version);
  assert.throws(()=>c.undo(version));
  assert.equal(c.snapshot().profile,'normal');
  c.approve(c.prepare());
  advance(600000);
  assert.equal(c.snapshot().profile,'normal');
  assert.equal(c.snapshot().events.at(-1).kind,'expired');
});

test('观察期应用连续异常回退加严版本，迟到请求、数据阻断和用户错误不触发回退',()=>{
  const {admit,control:c,send}=scenario();
  const old=admit('a','read');
  c.approve(c.prepare());
  old.finish(500);
  for(let i=0;i<3;i++){send('b','read',502,'egress');send('a','write',403)}
  send('a','read',500);
  send('a','read',500);
  assert.equal(c.snapshot().profile,'guarded');
  send();
  for(let i=0;i<3;i++)send('a','read',503);
  assert.equal(c.snapshot().profile,'normal');
  assert.equal(c.snapshot().events.at(-1).kind,'health-rollback');
  assert.ok(c.snapshot().events.some(x=>x.kind==='server-errors'));
});

test('告警输出错误不影响决策，审计有界且无来源标识',()=>{
  const {send,control}=scenario({onEvent(){throw Error('offline')}});
  for(let i=0;i<250;i++)send('private-peer','invalid',404,'request');
  const data=control.snapshot();
  assert.equal(data.events.length,128);
  assert.ok(data.totals.sinkErrors>0);
  assert.doesNotMatch(JSON.stringify(data),/private-peer|offline/);
});

test('异步输出阻塞时舍弃超限通知，仍保留本地计数和近期记录',async ()=>{
  let release;
  const waiting=new Promise(resolve=>{release=resolve});
  const {control,send}=scenario({onEvent:()=>waiting});
  for(let i=0;i<40;i++)send('a','invalid',404,'request');
  const snap=control.snapshot();
  assert.equal(snap.totals.sinkDropped,snap.events.length-16);
  assert.equal(snap.totals.blocked,40);
  release();
  await new Promise(resolve=>setImmediate(resolve));
  send('b','invalid',404,'request');
  assert.equal(control.snapshot().totals.sinkDropped,snap.totals.sinkDropped);
});
