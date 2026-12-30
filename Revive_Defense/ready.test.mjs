import test from 'node:test';
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {mkdtempSync,rmSync,readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {gunzipSync} from 'node:zlib';
import {openReady} from './ready/workspace.mjs';
import {selfCheck} from './ready/check.mjs';
import {stage} from './ready/pack.mjs';
import {shopPin} from './onboarding/center/linux/install.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function temporary(t){
  const path=mkdtempSync(join(tmpdir(),'revive-ready-'));
  t.after(()=>rmSync(path,{recursive:true,force:true,maxRetries:4}));
  return path;
}

test('防护版自检在独立内存实例同时验证允许与拒绝路径',async()=>{
  const result=await selfCheck();
  assert.equal(result.length,6);
  assert.match(result.at(-2),/拦截记录回读/);
  assert.match(result.at(-1),/多余价格字段已拦截，订单和库存未变/);
});

test('保护版首启、互斥、停机和重启：保留店铺和拦截，不覆盖旧工作台会话与文件',async t=>{
  const home=temporary(t);
  const marker=join(home,'.revive-local','store.sqlite');
  mkdirSync(join(home,'.revive-local'));
  writeFileSync(marker,'unrelated');
  const app=await openReady({home});
  t.after(()=>app.close());
  assert.match(app.base,/^http:\/\/127\.0\.0\.1:\d+$/);
  const get=(instance,endpoint,cookie='')=>fetch(instance.base+'/api/revive/'+endpoint,{headers:{cookie}});
  await assert.rejects(openReady({home}),/已打开|占用/);
  const response=await fetch(app.base+'/api/revive/setup',{
    method:'POST',headers:{origin:app.base,'content-type':'application/json'},
    body:JSON.stringify({name:'本机店主',password:randomUUID(),key:app.auth.setupKey})
  });
  assert.equal(response.status,200);
  const header=response.headers.get('set-cookie');
  assert.ok(header.startsWith('revive_ready=')&&header.includes('Path=/api/revive/; SameSite=Strict; HttpOnly;'));
  const cookie=header.split(';')[0];
  assert.equal((await get(app,'state?hours=12',cookie)).status,400);
  assert.equal((await get(app,'defense?hours=6',cookie.replace('revive_ready','revive_local'))).status,401);
  await app.close();
  const next=await openReady({home});
  t.after(()=>next.close());
  assert.ok(!next.auth.setupKey);
  const session=await get(next,'session','revive_local=unrelated; '+cookie);
  assert.equal(session.headers.get('x-revive-defense'),'1');
  assert.equal((await session.json()).user.role,'owner');
  const records=await (await get(next,'defense?hours=6',cookie)).json();
  assert.equal(records.counts.request,1);
  assert.equal(records.latest[0].status,400);
  assert.equal(readFileSync(marker,'utf8'),'unrelated');
  await next.close();
});

test('停机时拦截记录写入失败会报告错误，仍释放独占锁并允许重启',async t=>{
  const home=temporary(t);
  const app=await openReady({home});
  const writer=new DatabaseSync(join(home,'.revive-ready','defense.sqlite'));
  try{
    writer.exec('BEGIN IMMEDIATE');
    const response=await fetch(app.base+'/api/revive/state?hours=12');
    assert.equal(response.status,400);
    await response.text();
    const closing=app.close();
    assert.equal(app.close(),closing);
    await assert.rejects(closing,/拦截记录.*未能保存/);
  }finally{
    writer.close();
    await app.close().catch(()=>{});
  }
  const next=await openReady({home});
  await next.close();
});

test('组装白名单版本，新目录无私有状态；九文件交接包匹配安装器，两个入口可离线启动',async t=>{
  const output=join(temporary(t),'交付 副本');
  const staged=stage(output);
  assert.throws(()=>stage(output));
  const bytes=path=>readFileSync(join(output,path));
  assert.equal(sha(bytes('SHA256SUMS')),staged.manifestSHA256);
  const sums=bytes('SHA256SUMS').toString().trim().split('\n');
  assert.equal(sums.length,staged.files);
  const names=sums.map(line=>{
    const [hash,name]=line.split('  ');
    assert.equal(sha(bytes(name)),hash);
    return name;
  });
  assert.deepEqual(readdirSync(output,{recursive:true,withFileTypes:true})
    .filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name)).sort(),
    ['SHA256SUMS',...names].map(f=>join(output,f)).sort());
  assert.ok(!names.some(name=>/\.(?:sqlite|db|key|pem|log)|\.env|^\.git|approval\.json|binding\.json|receipt\.json/.test(name)));
  const shop=bytes('server/shop.tgz');
  assert.equal(sha(shop),staged.shopSHA256);
  assert.equal(sha(bytes('server/SHA256SUMS')),shopPin);
  const tar=process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
  const files=execFileSync(tar,['-tzf','-'],{input:shop,windowsHide:true}).toString().trim().split(/\r?\n/);
  assert.deepEqual(files,['app.css','app.js','auth.mjs','checks.mjs','guard.mjs','index.html','server.mjs','settings.mjs','shop.mjs']);
  const archive=gunzipSync(shop);
  let offset=0;
  for(const file of files){
    const data=execFileSync(tar,['-xOzf','-','--',file],{input:shop,windowsHide:true});
    assert.equal(sha(data),sha(bytes('Citadel_Workbench/live/'+file)));
    const header=archive.subarray(offset,offset+512);
    const field=(start,end)=>header.toString('ascii',start,end).split('\0')[0].trim();
    assert.equal(field(0,100),file);
    assert.equal(field(156,157),'0');
    assert.equal(header.toString('ascii',257,265),'ustar\0'+'00');
    assert.equal(parseInt(field(100,108),8),0o644);
    assert.equal(parseInt(field(108,116),8),0);
    assert.equal(parseInt(field(116,124),8),0);
    assert.equal(field(265,297),'root');
    assert.equal(field(297,329),'root');
    assert.equal(parseInt(field(124,136),8),data.length);
    offset+=512+Math.ceil(data.length/512)*512;
  }
  assert.ok(archive.length>=offset+1024&&archive.subarray(offset).every(byte=>byte===0));
  const {startCenter}=await import(pathToFileURL(join(output,'Revive_Defense/onboarding/center/server.mjs')));
  const center=await startCenter();
  t.after(()=>center.close());
  assert.equal((await fetch(center.origin+'/')).status,200);
  const start=resolve(output,'Revive_Defense/ready/start.mjs');
  const run=()=>execFileSync(process.execPath,[start,'check'],{cwd:output,
    env:{SystemRoot:process.env.SystemRoot,NODE_USE_ENV_PROXY:'1',NO_PROXY:'',HTTP_PROXY:'http://127.0.0.1:1'},
    windowsHide:true,timeout:30000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.match(run(),/隔离自检完成/);
  // Even a normal launch must reject a mixed delivery before first use.
  const handoff=join(output,'server/shop.tgz');
  writeFileSync(handoff,'incomplete');
  const home=temporary(t);
  const launch=()=>execFileSync(process.execPath,[start,'serve'],{cwd:output,
    env:{SystemRoot:process.env.SystemRoot,USERPROFILE:home,HOME:home},
    windowsHide:true,timeout:10000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.throws(launch,e=>e.status===1&&e.stderr.includes('发布文件核验失败'));
  assert.deepEqual(readdirSync(home),[]);
  writeFileSync(handoff,shop);
  writeFileSync(join(output,'Citadel_Workbench/live/app.css'),'test');
  assert.throws(run,e=>e.status===1&&e.stderr.includes('版本清单核验失败'));
});
