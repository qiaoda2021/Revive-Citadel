
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startCenter} from './server.mjs';
import {center,InputError} from './state.mjs';
import {openVault} from './vault.mjs';
import {digest,receipt,release,previousRelease,savedReleases,validateBinding} from './proof.mjs';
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

test('本机六步接入，真实隔离进程、单次交易演练、店主历史、探测上限及重置',async t=>{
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
  await assert.rejects(step(flow,'trial'),InputError);
  const active=await step(flow,'activate');
  assert.ok(Number.isSafeInteger(active.events.at)&&active.events.at>0);
  assert.deepEqual(active.events,{blocked:1,status:400,at:active.events.at});
  const before=await step(flow,'probe');
  assert.deepEqual(before.events,{blocked:2,status:400,at:before.events.at});
  assert.equal(before.trial,undefined);
  await assert.rejects(step(flow,'trial',{paidCents:1}),InputError);
  await assert.rejects(step(flow,'trial',{revision:active.revision}),InputError);
  assert.deepEqual(flow.read(),before);
  const send=globalThis.fetch,attempts={order:[],return:[],decision:[]};
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const action=new URL(url).pathname.split('/').at(-1);
    const response=await send(url,options);
    if(Object.hasOwn(attempts,action))attempts[action].push({body:options.body,status:response.status});
    return response;
  });
  const pending=step(flow,'trial');
  await assert.rejects(step(flow,'trial'),InputError);
  const after=await pending;
  assert.ok(Number.isSafeInteger(after.trial.at)&&after.trial.at>0);
  // 仅公开汇总，不把顾客身份、订单明细或登录凭据带入接入进度。
  const trial={ok:true,product:'方格笔记本',paidCents:2500,currentCents:3000,
    stock:[3,2,3],duplicates:{order:{status:409,stock:2},return:{status:409,stock:2},decision:{status:409,stock:3}},
    blockedBefore:2,blockedAfter:2,at:after.trial.at};
  assert.deepEqual(after,{...before,revision:before.revision+1,trial});
  await assert.rejects(step(flow,'trial'),InputError);
  assert.deepEqual(flow.read(),after);
  for(let i=3;i<=4;i++){
    const snapshot=await step(flow,'probe');
    assert.equal(snapshot.events.blocked,i);
    assert.deepEqual(snapshot.trial,trial);
  }
  await assert.rejects(step(flow,'probe'),InputError);
  for(const calls of Object.values(attempts)){
    assert.deepEqual(calls.map(c=>c.status),[200,409]);
    assert.equal(calls[1].body,calls[0].body);
  }
  assert.equal(flow.file('kit'),undefined);
  const rev=flow.read().revision;
  assert.equal((await step(flow,'reset')).step,1);
  assert.equal(flow.read().revision,rev+1);
  assert.equal(flow.read().events,undefined);
  assert.equal(flow.read().trial,undefined);
});

for(const [target,label] of [['order','订单'],['return','退货申请'],['decision','退货确认']])
test('演练'+label+'已提交但响应丢失，返回未确认且不重放',async t=>{
  const flow=center();
  t.after(()=>flow.close());
  await step(flow,'add',{mode:'demo'});
  for(const action of ['verify','install','check','observe','approve','activate'])await step(flow,action);
  const active=flow.read(),send=globalThis.fetch;
  let attempts=0,delivered=false,laterWrites=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(delivered&&options.method==='POST')laterWrites++;
    const response=await send(url,options);
    if(new URL(url).pathname!=='/api/revive/'+target)return response;
    attempts++;
    await response.text();
    delivered=response.status===200;
    throw Error('lost demo reply');
  });
  const result=await step(flow,'trial');
  assert.equal(delivered,true);
  assert.deepEqual(result,{...active,revision:active.revision+1,trial:{ok:false}});
  await assert.rejects(step(flow,'trial',{revision:active.revision}),InputError);
  await assert.rejects(step(flow,'trial'),InputError);
  assert.deepEqual((await step(flow,'probe')).trial,{ok:false});
  assert.equal(attempts,1);
  assert.equal(laterWrites,0);
  assert.equal((await step(flow,'reset')).trial,undefined);
});

for(const [target,problem] of [['order','响应异常'],['return','订单变化'],['decision','库存变化']]){
  test('重复提交后'+problem+'，整笔演练未确认且停止后续写入',async t=>{
    const flow=center();
    t.after(()=>flow.close());
    await step(flow,'add',{mode:'demo'});
    for(const action of ['verify','install','check','observe','approve','activate'])await step(flow,action);
    const send=globalThis.fetch;
    let injected=false,readBack=false,writes=0;
    t.mock.method(globalThis,'fetch',async(url,options)=>{
      if(injected&&options.method==='POST')writes++;
      const action=new URL(url).pathname.split('/').at(-1);
      const response=await send(url,options);
      if(action===target&&response.status===409){
        if(target==='order'){
          injected=true;
          return new Response(await response.text(),{status:200});
        }
        readBack=true;
      }else if(readBack&&action==='shop'){
        const data=await response.json();
        if(target==='return')data.orders[0].status='returned';
        else data.products.find(p=>p.id===data.orders[0].product).stock++;
        injected=true;
        readBack=false;
        return Response.json(data);
      }
      return response;
    });
    const after=await step(flow,'trial');
    assert.equal(injected,true);
    assert.deepEqual(after.trial,{ok:false});
    await assert.rejects(step(flow,'trial'),InputError);
    assert.equal(writes,0);
  });
}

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
  await assert.rejects(step(flow,'trial'),InputError);
  assert.deepEqual(flow.read(),done);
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

for(const version of savedReleases)test('旧档案沿用原包、签名和手动清单，拒绝跨版本收据 '+version.slice(0,7),async t=>{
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
  if(version!==release)assert.throws(()=>validateBinding(binding));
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
