import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {copyFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {startCenter} from './onboarding/center/server.mjs';

async function fixture(t){
  let writes=0;
  const forbidden=()=>{writes++;throw Error('unexpected operation')};
  const app=await startCenter({storage:{load(){},save:forbidden,close(){}},lookup:forbidden,build:forbidden});
  t.after(()=>app.close());
  const {origin}=app;
  const headers={origin,'content-type':'application/json'};
  const post=(path,body,extra={})=>fetch(origin+'/api/'+path,{method:'POST',headers:{...headers,...extra},body});
  const read=async()=>await (await fetch(origin+'/api/state',{headers})).json();
  const probe=(body='{}',extra)=>post('kit-check',body,extra);
  assert.equal((await probe()).status,401);
  const {session}=await (await post('unlock',JSON.stringify({ticket:new URL(app.url).hash.slice(1)}))).json();
  headers['x-revive-session']=session;
  const initial=await read();
  assert.equal((await probe()).status,403);
  headers['x-revive-token']=initial.token;
  return {origin,headers,probe,post,read,initial,writes:()=>writes};
}

test('本机打包预检只接受第 1 步的同源已解锁请求，不接收站点、路径或其他参数',async t=>{
  const {origin,headers,probe,post,read,initial,writes}=await fixture(t);
  assert.equal((await fetch(origin+'/api/kit-check',{headers})).status,403);
  for(const extra of [{origin:'https://other.example'},{'sec-fetch-site':'cross-site'},{'x-revive-token':'bad'}])
    assert.equal((await probe('{}',extra)).status,403);
  assert.equal((await probe('{}',{'x-revive-session':'bad'})).status,401);
  for(const body of ['null','[]','42','""','{','{"origin":"https://other.example"}','{"path":"private"}']){
    const response=await probe(body);
    assert.equal(response.status,409);
    assert.deepEqual(Object.keys(await response.json()),['error']);
  }
  assert.deepEqual(await read(),initial);
  assert.equal((await post('action',JSON.stringify({action:'add',revision:initial.revision,mode:'demo'}))).status,200);
  const response=await probe();
  assert.equal(response.status,409);
  assert.deepEqual(Object.keys(await response.json()),['error']);
  assert.equal((await read()).step,2);
  assert.equal(writes(),0);
});

test('同步发起的预检共用一次隔离打包，只返回固定摘要，不改档案和向导进度',async t=>{
  const {probe,read,initial,writes}=await fixture(t);
  let workers=0;
  function started(){workers++}
  process.on('worker',started);
  t.after(()=>process.off('worker',started));
  const responses=await Promise.all([probe(),probe()]);
  const [first,second]=await Promise.all(responses.map(async response=>{
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    return response.json();
  }));
  assert.deepEqual(first,second);
  assert.equal(workers,1);
  assert.deepEqual(Object.keys(first).sort(),['checks','ok']);
  assert.equal(first.ok,true);
  assert.deepEqual(first.checks.map(c=>c.title),['运行环境','发布文件','系统归档工具','临时目录','模拟打包']);
  for(const row of first.checks){
    assert.deepEqual(Object.keys(row).sort(),['detail','passed','title']);
    assert.equal(row.passed,true);
    assert.ok(row.detail.length>0);
  }
  assert.doesNotMatch(JSON.stringify(first),/receiptKey|privateKey|PUBLIC KEY|https:|rv-0000|\.tgz|[a-z0-9_-]{40}/i);
  assert.deepEqual(await read(),initial);
  assert.equal(writes(),0);
});

test('后台预检期间可使用向导，另一标签页推进后不再交付旧结果',async t=>{
  const {probe,post,read,initial}=await fixture(t);
  const starting=once(process,'worker',{signal:AbortSignal.timeout(10000)});
  const pending=probe();
  await starting;
  const add=await post('action',JSON.stringify({action:'add',revision:initial.revision,mode:'demo'}));
  assert.equal(add.status,200);
  const result=await pending;
  assert.equal(result.status,409);
  assert.deepEqual(Object.keys(await result.json()),['error']);
  assert.equal((await read()).step,2);
});

test('缺少发布文件时报告处理方向，隐藏诊断路径且不试打包',async t=>{
  const root=mkdtempSync(join(tmpdir(),'revive-kit-check-'));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}));
  const kit='onboarding/center/kit.mjs';
  for(const file of [kit,'onboarding/center/proof.mjs','staging/baseline.json','staging/candidate.json','staging/run.mjs']){
    const dest=join(root,'Revive_Defense',file);
    mkdirSync(dirname(dest),{recursive:true});
    copyFileSync(new URL(file,import.meta.url),dest);
  }
  const {checkKit}=await import(pathToFileURL(join(root,'Revive_Defense',kit)));
  const report=await checkKit();
  assert.equal(report.ok,false);
  const files=report.checks.find(c=>c.title==='发布文件');
  assert.equal(files.passed,false);
  assert.match(files.detail,/重新解压/);
  assert.equal(report.checks.some(c=>c.title==='模拟打包'),false);
  assert.doesNotMatch(JSON.stringify(report),/Revive_Defense|Citadel_Workbench|revive-kit-check-|ENOENT|Error/);
});
