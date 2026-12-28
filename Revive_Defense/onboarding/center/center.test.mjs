
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startCenter} from './server.mjs';
import {center,InputError} from './state.mjs';
import {openVault} from './vault.mjs';
import {digest,receipt,release,previousRelease,validateBinding} from './proof.mjs';
import {supportsGuided} from './kit.mjs';
import {operate} from './connect.mjs';

const day=86400000;
const shop={mode:'server',origin:'HTTPS://SHOP.MERCHANT.CN/',name:'  文具屋  '};
const checks=[{title:'模拟环境',detail:'仅使用测试收据',passed:true}];
function step(flow,action,fields={}){
  return flow.apply({action,revision:flow.read().revision,...fields});
}
function unpack(bytes,name){
  const tar=process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
  return execFileSync(tar,name?['-xOzf','-','--',name]:['-tzf','-'],{input:bytes,windowsHide:true});
}

test('本机六步接入，真实隔离进程、店主历史、探测上限及重置',async t=>{
  const flow=center({lookup:()=>assert.fail('no DNS in demo')});
  t.after(()=>flow.close());
  assert.equal((await step(flow,'add',{mode:'demo'})).step,2);
  await assert.rejects(step(flow,'install'),InputError);
  await step(flow,'verify');
  const installed=await step(flow,'install');
  assert.equal(installed.checks.length,4);
  assert.ok(installed.checks.every(c=>c.passed));
  assert.equal((await step(flow,'check')).step,5);
  await assert.rejects(step(flow,'approve'),InputError);
  const {dna}=await step(flow,'observe');
  assert.equal(dna.checks,21);
  assert.equal(dna.rules.length,5);
  await assert.rejects(step(flow,'activate'),InputError);
  assert.equal((await step(flow,'approve')).step,6);
  assert.equal((await step(flow,'activate')).events.blocked,1);
  for(let i=2;i<=4;i++)assert.equal((await step(flow,'probe')).events.blocked,i);
  await assert.rejects(step(flow,'probe'),InputError);
  assert.equal(flow.file('kit'),undefined);
  const rev=flow.read().revision;
  assert.equal((await step(flow,'reset')).step,1);
  assert.equal(flow.read().revision,rev+1);
  assert.equal(flow.read().events,undefined);
});

test('仅验证精确 TXT，拒绝并发和旧页面写入，七天后可原站续验',async t=>{
  let clock=Date.now(),lookup,called;
  const flow=center({now:()=>clock,lookup:host=>{called=host;return lookup},build:()=>Buffer.from('stub')});
  t.after(()=>flow.close());
  for(const origin of ['http://shop.merchant.cn','localhost','127.0.0.1','example.com','shop.merchant.cn:443','shop.merchant.cn/order'])
    await assert.rejects(step(flow,'add',{...shop,origin}),InputError);
  const first=await step(flow,'add',shop);
  assert.equal(first.origin,'https://shop.merchant.cn');
  assert.equal(first.name,'文具屋');
  assert.equal(flow.file('kit'),undefined);
  await assert.rejects(step(flow,'verify',{revision:0}),InputError);
  await assert.rejects(step(flow,'verify',{extra:'irrelevant'}),InputError);
  let finish;
  lookup=new Promise(resolve=>{finish=resolve});
  const pending=step(flow,'verify');
  await assert.rejects(step(flow,'reset'),InputError);
  finish([[first.challenge.value+' ']]);
  await assert.rejects(pending,InputError);
  assert.equal(called,'_revive.shop.merchant.cn');
  clock+=day;
  lookup=[[first.challenge.value]];
  await assert.rejects(step(flow,'verify'),InputError);
  const renewed=await step(flow,'renew');
  assert.notEqual(renewed.challenge.value,first.challenge.value);
  await assert.rejects(step(flow,'verify'),InputError);
  lookup=[[renewed.challenge.value.slice(0,5),renewed.challenge.value.slice(5)]];
  assert.equal((await step(flow,'verify')).step,3);
  const {kit}=await step(flow,'build');
  await assert.rejects(step(flow,'renew'),InputError);
  clock+=7*day;
  assert.equal(flow.file('kit'),undefined);
  assert.equal(flow.file('guide'),undefined);
  await assert.rejects(step(flow,'install',{receipt:'{}'}),/重新验证域名/);
  lookup=[[(await step(flow,'renew')).challenge.value]];
  assert.equal(flow.file('kit'),undefined);
  const recovered=await step(flow,'verify');
  assert.equal(recovered.step,3);
  assert.equal(recovered.id,first.id);
  assert.deepEqual(recovered.kit,kit);
  assert.equal(digest(flow.file('kit').bytes),kit.sha256);
});

test('真实打包、私有档案重启、批准更新、模拟安装与入口收据闭环',async t=>{
  const home=mkdtempSync(join(tmpdir(),'revive-onboarding-'));
  let flow,txt;
  let clock;
  const open=()=>center({storage:openVault(home),lookup:()=>[[txt]],now:()=>clock??Date.now()});
  t.after(async()=>{await flow?.close();rmSync(home,{recursive:true,maxRetries:3})});
  flow=open();
  assert.throws(()=>openVault(home));
  txt=(await step(flow,'add',shop)).challenge.value;
  const {id,origin}=await step(flow,'verify');
  const state=await step(flow,'build');
  assert.doesNotMatch(JSON.stringify(state),/receiptKey|privateKey|BEGIN |publicKey/);
  await flow.close();
  flow=open();
  assert.deepEqual(flow.read(),state);
  const {name,bytes}=flow.file('kit');
  assert.equal(name,'revive-'+id+'.tgz');
  assert.equal(digest(bytes),state.kit.sha256);
  assert.equal(state.kit.guided,true);
  assert.equal(supportsGuided(bytes),true);
  assert.ok(flow.file('guide').bytes.includes('connect.mjs doctor'));
  const manifest=unpack(bytes,'runtime/SHA256SUMS');
  assert.equal(digest(manifest),release);
  const inventory=['binding.json','connect.mjs','proof.mjs','linux/index.mjs','linux/install.mjs',
    'linux/README.md','linux/ingress.mjs','linux/doctor.mjs','linux/system.mjs','runtime/SHA256SUMS'];
  for(const line of manifest.toString().trimEnd().split('\n')){
    const [hash,path]=line.split('  ');
    inventory.push('runtime/'+path);
    assert.equal(digest(unpack(bytes,'runtime/'+path)),hash);
  }
  assert.deepEqual(unpack(bytes).toString().trimEnd().split(/\r?\n/).sort(),inventory.sort());
  const binding=JSON.parse(unpack(bytes,'binding.json'));
  assert.deepEqual(binding.site,{id,origin});
  assert.deepEqual(Object.keys(binding).sort(),['created','publicKey','receiptKey','release','site','version']);
  const result={ok:true,checks};
  const records={};
  const record=(key,data)=>{records[key]=JSON.stringify(data)};
  const ops={install:()=>result,inspect:()=>result,activate:()=>result};
  await operate('install',binding,ops,{record});
  await assert.rejects(step(flow,'install',{receipt:'{}'}),InputError);
  assert.equal((await step(flow,'install',{receipt:records.receipt})).step,4);
  assert.equal((await step(flow,'check')).step,5);
  await step(flow,'observe');
  assert.equal(flow.file('approval'),undefined);
  await step(flow,'approve');
  const old=JSON.parse(flow.file('approval').bytes);
  const stale=JSON.stringify(receipt(binding,'active',checks,old));
  clock=old.body.expires;
  assert.equal(flow.file('approval'),undefined);
  await assert.rejects(step(flow,'activate',{receipt:stale}),InputError);
  clock=undefined;
  await new Promise(resolve=>setTimeout(resolve,15));
  await step(flow,'reapprove');
  await assert.rejects(step(flow,'activate',{receipt:stale}),InputError);
  const approval=JSON.parse(flow.file('approval').bytes);
  await operate('activate',binding,ops,{approval,record});
  await operate('verify',binding,ops,{approval,record,probe:()=>checks[0]});
  await assert.rejects(step(flow,'activate',{receipt:records.receipt}),InputError);
  const done=await step(flow,'activate',{receipt:records.active});
  assert.equal(done.active,true);
  await assert.rejects(step(flow,'reapprove'),InputError);
  await step(flow,'reset');
  await flow.close();
  flow=open();
  assert.equal(flow.read().step,1);
  assert.equal(flow.file('kit'),undefined);
});

test('上一版未建包的档案继续使用新版构建，其他版本与不一致绑定不恢复',async t=>{
  let saved,txt;
  const storage={close(){},load:()=>structuredClone(saved),save:data=>{saved=structuredClone(data)}};
  let flow=center({storage,lookup:()=>[[txt]]});
  txt=(await step(flow,'add',shop)).challenge.value;
  await step(flow,'verify');
  await flow.close();
  saved.privateData.release='unknown';
  assert.throws(()=>center({storage}),/档案版本/);
  saved.privateData.release=previousRelease;
  flow=center({storage,build:b=>{assert.equal(b.release,release);return Buffer.from('new')}});
  await step(flow,'build');
  assert.equal(saved.privateData.release,release);
  await flow.close();
  saved.privateData.release=previousRelease;
  assert.throws(()=>center({storage}),/档案版本/);
});

for(const version of [release,previousRelease])test('旧档案沿用原包、签名和手动清单，拒绝跨版本收据 '+version.slice(0,7),async t=>{
  const {mkdirSync,writeFileSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'revive-old-kit-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'linux'));
  writeFileSync(join(dir,'connect.mjs'),"const commands=['inspect','install','activate','verify','rollback'];");
  writeFileSync(join(dir,'linux/README.md'),'旧版 <id> 手动 inspect install activate verify rollback');
  const tar=process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
  const bytes=execFileSync(tar,['-czf','-','--','connect.mjs','linux/README.md'],{cwd:dir,windowsHide:true});
  let saved,txt;
  const storage={close(){},load:()=>structuredClone(saved),save:data=>{saved=structuredClone(data)}};
  let flow=center({storage,lookup:()=>[[txt]],build:()=>bytes});
  txt=(await step(flow,'add',shop)).challenge.value;
  await step(flow,'verify');
  await step(flow,'build');
  delete saved.current.kit.guided;
  saved.privateData.release=saved.privateData.binding.release=version;
  const {binding,privateKey}=saved.privateData;
  if(version===previousRelease)assert.throws(()=>validateBinding(binding));
  await flow.close();
  flow=center({storage});
  t.after(()=>flow.close());
  assert.equal(flow.read().kit.guided,false);
  assert.deepEqual(flow.file('kit').bytes,bytes);
  const guide=flow.file('guide').bytes.toString();
  assert.ok(guide.includes('旧版 '+binding.site.id)&&guide.includes(digest(bytes)));
  assert.doesNotMatch(guide,/doctor|--report|deploy/);
  const submit=(action,kind,approval)=>step(flow,action,{receipt:JSON.stringify(receipt(binding,kind,checks,approval))});
  const other={...binding,release:version===release?previousRelease:release};
  await assert.rejects(step(flow,'install',{receipt:JSON.stringify(receipt(other,'install',checks))}),InputError);
  await assert.rejects(submit('install','ready'),InputError);
  await submit('install','install');
  await step(flow,'check');
  await step(flow,'observe');
  await step(flow,'approve');
  assert.equal(saved.privateData.privateKey,privateKey);
  const approval=JSON.parse(flow.file('approval').bytes);
  assert.equal(approval.body.scope,'start-private-services');
  assert.equal(approval.body.release,version);
  assert.throws(()=>receipt(other,'active',checks,approval));
  assert.equal((await submit('activate','active',approval)).active,true);
});

test('本机一次性解锁、来源限制、写入令牌与错误响应隔离',async t=>{
  const app=await startCenter();
  t.after(()=>app.close());
  const {origin}=app;
  const unlock='/api/unlock',action='/api/action';
  const payload=JSON.stringify({ticket:new URL(app.url).hash.slice(1)});
  const post=(path,body,headers={})=>fetch(origin+path,{method:'POST',body,
    headers:{origin,'content-type':'application/json',...headers}});
  for(const path of ['/api/state','/api/kit','/api/guide','/api/approval'])assert.equal((await fetch(origin+path)).status,401);
  assert.equal((await post(unlock,payload,{origin:'https://outsider.example'})).status,403);
  const {session}=await (await post(unlock,payload)).json();
  assert.equal((await post(unlock,payload)).status,403);
  const headers={'x-revive-session':session};
  const response=await fetch(origin+'/api/state',{headers});
  assert.equal(response.headers.get('cache-control'),'no-store');
  const {token}=await response.json();
  const body=JSON.stringify({action:'add',revision:0,...shop});
  assert.equal((await post(action,body,headers)).status,403);
  headers['x-revive-token']=token;
  const added=await post(action,body,headers);
  assert.equal(added.status,200);
  const {state}=await added.json();
  const bad=await post(unlock,'{');
  assert.equal(bad.status,400);
  assert.deepEqual(Object.keys(await bad.json()),['error']);
  assert.equal((await post(action,body,headers)).status,409);
  headers['x-revive-site']=state.id;
  headers['x-revive-revision']=String(state.revision);
  assert.equal((await fetch(origin+'/api/kit',{headers})).status,404);
  for(const name of ['kit','guide','approval']){
    for(const changed of [{'x-revive-site':'other'},{'x-revive-revision':'0'}]){
      const denied=await fetch(origin+'/api/'+name,{headers:{...headers,...changed}});
      assert.equal(denied.status,409);
    }
  }
  const reset=JSON.stringify({action:'reset',revision:state.revision});
  assert.equal((await post(action,reset,headers)).status,200);
  for(const name of ['kit','guide','approval'])
    assert.equal((await fetch(origin+'/api/'+name,{headers})).status,409);
});
