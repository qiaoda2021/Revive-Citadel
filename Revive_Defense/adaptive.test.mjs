import test from 'node:test';
import assert from 'node:assert/strict';
import {createPolicy} from './policy.mjs';

function fixture(){
  let time=0;
  const {admit,control}=createPolicy({now:()=>time});
  function send(group='account',peer='sample-peer'){
    const result=admit(peer,group);
    if(result.finish){result.finish(200);return 0}
    assert.equal(result.status,429);
    return result.retry;
  }
  return {admit,control,send,advance:ms=>{time+=ms}};
}

test('瞬时并发超额与遵守 Retry-After 的重试不增加退避',()=>{
  for(const guarded of [false,true])for(const group of ['account','review']){
    const {send,control,advance}=fixture();
    advance(8.528); // fractional clocks previously rounded some exact retries up by 1s
    if(guarded)control.approve(control.prepare());
    for(let i=0;i<(guarded?5:8);i++)assert.equal(send(group),0);
    for(let i=0;i<24;i++){
      const retry=send(group);
      assert.ok(retry>0);
      for(let j=0;j<25;j++)assert.equal(send(group),retry);
      advance(retry*1000);
      assert.equal(send(group),0);
    }
    assert.equal(control.snapshot().totals.alerts,0);
  }
});

test('同一出口三个客户端错峰各自按秒重试，不长期累积超额判定',()=>{
  const {send,advance,control}=fixture();
  for(let i=0;i<7;i++)assert.equal(send('review'),0);
  for(let i=0;i<60;i++){
    assert.equal(send('review'),0);
    advance(250);
    assert.equal(send('review'),1);
    advance(500);
    assert.equal(send('review'),1);
    advance(250);
  }
  assert.equal(control.snapshot().totals.alerts,0);
});

test('同来源同组须持续提前重试，触发时仍只记一次拦截，不影响其他来源或分组',()=>{
  const {send,control,advance}=fixture();
  for(let i=0;i<8;i++)assert.equal(send(),0);
  assert.equal(send(),4);
  for(const ms of [1000,1000,1000,0,0,0,0]){
    advance(ms);
    assert.ok(send()<=3);
  }
  assert.equal(control.snapshot().totals.alerts,0);
  assert.equal(send(),8);
  const snap=control.snapshot();
  assert.equal(snap.totals.alerts,1);
  assert.equal(snap.totals.blocked,9);
  assert.equal(snap.events.at(-1).kind,'rate');
  assert.doesNotMatch(JSON.stringify(snap),/sample-peer/);
  assert.equal(send('account','other'),0);
  for(const group of ['review','read','asset','write','dashboard'])assert.equal(send(group),0);
  for(let i=0;i<100;i++)assert.equal(send(),8);
  assert.equal(control.snapshot().events.at(-1).kind,'cooldown');
  advance(7999.999);
  assert.equal(send(),1);
  advance(0.001);
  assert.equal(send(),0);
  assert.equal(send(),4);
  assert.equal(control.snapshot().active,0);
});

// Drain remaining account credit; then send 12 premature retries over 3s.
function pressure({send,advance}){
  let first;
  for(let i=0;i<9&&!first;i++)first=send();
  assert.equal(first,4);
  for(let i=0;i<11;i++){advance(250);assert.ok(send()<=4)}
  advance(250);
  return send();
}

test('反复超额退避逐级增加，封顶 30 秒；到期 60 秒后重新从短暂停开始',()=>{
  const f=fixture();
  for(const delay of [8,16,30,30]){
    assert.equal(pressure(f),delay);
    f.advance(delay*1000);
  }
  f.advance(57000);
  assert.equal(pressure(f),8);
  assert.equal(f.control.snapshot().profile,'normal');
  assert.equal(f.control.snapshot().totals.alerts,5);
});

test('审批切换不继承未达阈值的样本，也不取消已经生效的退避',()=>{
  const {send,advance,control}=fixture();
  for(let i=0;i<9;i++)send();
  for(let i=0;i<11;i++){advance(250);send()}
  const version=control.approve(control.prepare());
  advance(250);
  assert.ok(send()<8);
  // A refill admits the attempt at 5s; only rejected attempts count.
  for(let i=0;i<13;i++){advance(250);send()}
  assert.equal(send(),8);
  control.undo(version);
  assert.equal(send(),8);
  assert.equal(control.snapshot().profile,'normal');
});

test('在途的五次接收超时仍可触发独立的 30 秒失败冷却',()=>{
  const f=fixture();
  const pending=Array.from({length:5},()=>f.admit('sample-peer','account',true));
  assert.equal(pressure(f),8);
  f.advance(1000);
  for(const lease of pending)lease.finish(408,'request');
  assert.equal(f.send(),30);
  f.advance(29999);
  assert.equal(f.send(),1);
  f.advance(1);
  assert.equal(f.send(),0);
  const {totals,active}=f.control.snapshot();
  assert.equal(active,0);
  assert.equal(totals.received,totals.completed+totals.blocked);
});

test('模拟持续超额 60 秒：仅降低账号和复核的放行量，其他组维持原始令牌额度',()=>{
  const {send,advance,control}=fixture();
  const accepted={asset:0,read:0,dashboard:0,write:0,account:0,review:0};
  for(let i=0;i<960;i++){
    for(const group of Object.keys(accepted))if(!send(group))accepted[group]++;
    advance(62.5);
  }
  // Original bucket ceiling = capacity + floor((60 - 1/16) * refill rate).
  assert.equal(accepted.asset,767);
  assert.equal(accepted.read,524);
  assert.equal(accepted.dashboard,263);
  assert.equal(accepted.write,195);
  assert.equal(accepted.account,10); // originally 22
  assert.equal(accepted.review,19); // originally 67
  assert.equal(control.snapshot().events.length,128);
});
