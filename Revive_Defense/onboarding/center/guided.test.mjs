import test from 'node:test';
import assert from 'node:assert/strict';
import {dependencies} from './linux/doctor.mjs';
import {operate} from './connect.mjs';
import {newBinding,approve,readReceipt,receipt,managedScope,verifyApproval} from './proof.mjs';
import {center} from './state.mjs';

const site={id:'rv-abcdef012345',origin:'https://shop.revive.example.edu'};
const check={title:'模拟环境',detail:'测试',passed:true};
const dna={ok:true,rules:[check]};
function mock(){
  const {binding,privateKey}=newBinding(site);
  const approval=approve(binding,privateKey,dna,Date.now(),managedScope);
  const manual=approve(binding,privateKey,dna);
  const calls=[],records=[];
  const result=name=>{calls.push(name);return {ok:true,checks:[check]}};
  const ops={
    dependencies:()=>result('deps').checks,doctor:()=>result('doctor'),install:()=>result('install'),
    activate:args=>{assert.equal(args.persist,true);return result('activate')},
    inspect:args=>{assert.equal(args.active,true);return result('inspect')},
    checkIngress:()=>result('preflight'),switchIngress:async(_,verify)=>{result('cutover');await verify()},
    pauseIngress:()=>result('pause'),rollback:()=>({...result('rollback'),revokedGeneration:0})
  };
  const invoke=(action,opts={})=>operate(action,binding,ops,{approval,confirmation:'--confirm-'+site.id,
    probe:()=>result('https').checks[0],record:(kind,value)=>records.push([kind,JSON.stringify(value)]),...opts});
  return {manual,binding,approval,calls,records,ops,invoke};
}

test('依赖检查一次报告多项缺失且不暴露底层诊断',()=>{
  const fail=()=>{throw Error('private filename')};
  const checks=dependencies(site,{account:fail,platform(){}},path=>{if(path.includes('nginx'))fail()},fail);
  assert.equal(checks.length,9);
  assert.equal(checks.filter(c=>!c.passed).length,5);
  assert.doesNotMatch(JSON.stringify(checks),/private filename/);
});

test('只读检查不安装，明确批准后再切流，先验证维护再撤回',async()=>{
  const {binding,approval,calls,records,invoke}=mock();
  await invoke('doctor');
  assert.deepEqual(calls,['deps','doctor']);
  await invoke('deploy');
  await invoke('withdraw',{approval:undefined});
  assert.deepEqual(calls,['deps','doctor','preflight','install','activate','inspect','cutover','https','pause','rollback']);
  assert.deepEqual(records.map(([name])=>name),['ready','active','withdrawn']);
  for(const [kind,data] of records)assert.ok(readReceipt(binding,data,kind,approval).length);
});

test('原版批准、缺少站点确认、异站批准均不能触发安装与切流',async()=>{
  const {binding,manual,ops,calls,invoke,records}=mock();
  const other=newBinding(site);
  assert.throws(()=>verifyApproval(binding,manual,Date.now(),managedScope));
  for(const opts of [{approval:manual},{approval:undefined},{confirmation:'--confirm-other'},
    {approval:approve(other.binding,other.privateKey,dna,Date.now(),managedScope)}]){
    await assert.rejects(invoke('deploy',opts));
  }
  await assert.rejects(invoke('withdraw',{confirmation:undefined}));
  assert.deepEqual(calls,[]);
  ops.checkIngress=()=>{throw Error('changed route')};
  await assert.rejects(invoke('deploy'));
  assert.deepEqual(calls,[]);
  assert.equal(records.length,0);
});

test('启用或入口核验失败不发成功收据，撤回未确认维护时不停服务',async()=>{
  for(const stage of ['doctor','install','activate','inspect','switchIngress','pauseIngress']){
    const {ops,invoke,records,calls}=mock();
    ops[stage]=()=>{throw Error(stage)};
    await assert.rejects(invoke(stage==='doctor'?'doctor':stage==='pauseIngress'?'withdraw':'deploy'));
    assert.equal(records.length,0);
    assert.ok(!calls.includes('rollback'));
  }
  const {ops,invoke,records}=mock();
  ops.switchIngress=()=>{};
  await assert.rejects(invoke('deploy'));
  assert.equal(records.length,0);
});

test('切流失败只请求清理本次新启动的单元，保留已运行的服务',async()=>{
  for(const started of [true,false]){
    const {ops,invoke,records}=mock();
    let cleaned=false;
    ops.activate=()=>({ok:true,checks:[check],started});
    ops.rollback=async args=>{
      assert.equal(args.failedStart,true);
      assert.equal(args.generation,0);
      cleaned=true;
      return {ok:true};
    };
    await assert.rejects(invoke('deploy',{probe:()=>{throw Error('TLS failed')}}));
    assert.equal(cleaned,started);
    assert.equal(records.length,0);
  }
});

test('接入中心验证自动模式批准、撤回先后和重新签发，拒绝旧启用回执',async t=>{
  let binding,txt,clock=Date.now();
  const flow=center({now:()=>clock,lookup:()=>[[txt]],learn:()=>dna,build:b=>{binding=b;return Buffer.from('test')}});
  t.after(()=>flow.close());
  const step=(action,data={})=>flow.apply({revision:flow.read().revision,action,...data});
  const imported=(kind,approval=null,at=clock)=>({receipt:JSON.stringify(receipt(binding,kind,[check],approval,at))});
  txt=(await step('add',{mode:'server',origin:site.origin,name:'测试店'})).challenge.value;
  await step('verify');
  await step('build');
  assert.equal((await step('install',imported('ready'))).managed,true);
  await step('check');
  await step('observe');
  await assert.rejects(step('approve'));
  await step('approveIngress');
  const approved=JSON.parse(flow.file('approval').bytes);
  verifyApproval(binding,approved,clock,managedScope);
  const active=imported('active',approved);
  await step('activate',active);
  await assert.rejects(step('withdrawn',imported('withdrawn',null,clock-1)));
  clock+=1000;
  const cleared=await step('withdrawn',imported('withdrawn'));
  assert.equal(cleared.active,false);
  assert.equal(cleared.approved,false);
  assert.equal(flow.file('approval'),undefined);
  await assert.rejects(step('activate',active));
  await step('reapproveIngress');
  const newer=JSON.parse(flow.file('approval').bytes);
  assert.equal(newer.body.generation,1);
  await assert.rejects(step('activate',active));
  await assert.rejects(step('withdrawn',imported('withdrawn',approved)));
  clock+=10;
  const lost=imported('active',newer);
  clock+=86400000;
  const closing=imported('withdrawn',newer);
  const withdrawn=await step('activate',closing);
  assert.ok(withdrawn.withdrawn&&!withdrawn.approved&&!withdrawn.active);
  await assert.rejects(step('activate',lost));
  await step('reapproveIngress');
  const latest=JSON.parse(flow.file('approval').bytes);
  assert.equal(latest.body.generation,2);
  const delayed=imported('withdrawn',latest);
  clock+=200;
  await step('reapproveIngress');
  assert.equal((await step('withdrawn',delayed)).withdrawn,true);
});

test('丢失启用收据后可在 DNS 续验重启后返回登记撤回，重新批准仍需验证',async t=>{
  let binding,txt,clock=Date.now(),saved;
  const storage={load:()=>structuredClone(saved),save:data=>{saved=structuredClone(data)},close(){}};
  const restart=()=>center({storage,now:()=>clock,lookup:()=>[[txt]],learn:()=>dna,
    build:b=>{binding=b;return Buffer.from('test')}});
  let flow=restart();
  t.after(()=>flow.close());
  const step=(action,data={})=>flow.apply({revision:flow.read().revision,action,...data});
  const imported=(kind,generation=0)=>({receipt:JSON.stringify(receipt(binding,kind,[check],null,clock,generation))});
  txt=(await step('add',{mode:'server',origin:site.origin,name:'测试店'})).challenge.value;
  await assert.rejects(step('cancelRenew'));
  await step('verify');
  await step('build');
  await step('install',imported('ready'));
  for(const action of ['check','observe','approveIngress'])await step(action);
  clock+=7*86400000;
  assert.equal((await step('renew')).step,2);
  await flow.close();
  flow=restart();
  await assert.rejects(step('verify'));
  assert.equal((await step('cancelRenew')).step,6);
  assert.equal(flow.file('approval'),undefined);
  await assert.rejects(step('reapproveIngress'),/域名验证/);
  await assert.rejects(step('activate'),/域名验证/);
  await assert.rejects(step('withdrawn',imported('withdrawn',1)),/收据不匹配/);
  assert.equal((await step('withdrawn',imported('withdrawn'))).withdrawn,true);
  await assert.rejects(step('reapproveIngress'),/域名验证/);
  txt=(await step('renew')).challenge.value;
  assert.equal((await step('verify')).step,6);
  await step('reapproveIngress');
  assert.equal(JSON.parse(flow.file('approval').bytes).body.generation,1);
});
