import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,linkSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {gunzipSync,gzipSync} from 'node:zlib';
import {privateDir} from './onboarding/center/vault.mjs';
import {stage} from './ready/pack.mjs';
import {openReady} from './ready/workspace.mjs';

const root=resolve(import.meta.dirname,'..');
const hash=data=>createHash('sha256').update(data).digest('hex');
function temporary(t){
  const home=mkdtempSync(join(tmpdir(),'revive-private-doctor-'));
  t.after(()=>rmSync(home,{recursive:true,force:true,maxRetries:4}));
  return home;
}

function run(home,dir,code,extra={}){
  const result=spawnSync(process.execPath,['Revive_Defense/ready/start.mjs','doctor'],{
    cwd:dir,env:{SystemRoot:process.env.SystemRoot,HOME:home,USERPROFILE:home,...extra},
    encoding:'utf8',windowsHide:true,timeout:30000
  });
  const report=result.stdout+result.stderr;
  assert.ok(!report.includes(home)&&!report.includes(dir));
  assert.doesNotMatch(report,/private-doctor|private-sentinel|\.sqlite|\.ai-key|at file:/);
  assert.equal(result.status,code,report);
  assert.match(report,code?/体检未通过/:/只读体检通过/);
  return report;
}

test('源码只读体检不创建数据目录；拒绝服务凭据环境和非私有目录',t=>{
  const home=temporary(t),dir=join(home,'.revive-ready');
  assert.match(run(home,root,0),/源码版.*尚未打包/);
  assert.deepEqual(readdirSync(home),[]); // not even a new AppData directory
  assert.match(run(home,root,1,{CREDENTIALS_DIRECTORY:'private-sentinel'}),/✗ 数据目录/);
  assert.equal(existsSync(dir),false);
  mkdirSync(dir,{mode:0o500});
  assert.match(run(home,root,1),/✗ 数据目录/);
});

test('本机用户目录允许末尾分隔符，仍拒绝相对路径、上级跳转和目录链接',t=>{
  const home=temporary(t),child=join(home,'child'),link=join(home,'alias');
  mkdirSync(child);
  symlinkSync(child,link,process.platform==='win32'?'junction':'dir');
  assert.match(run(home+sep,root,0),/尚未创建/);
  assert.match(run(home+'//',root,0),/尚未创建/);
  for(const invalid of ['private-doctor-relative'+sep,child+sep+'..'+sep,link+sep])
    assert.match(run(invalid,root,1),/✗ 数据目录/);
  assert.equal(existsSync(join(home,'.revive-ready')),false);
  assert.equal(existsSync(join(child,'.revive-ready')),false);
  assert.deepEqual(readdirSync(child),[]);
});

test('工作台拒绝相对用户目录、上级跳转和链接祖先，拒绝前不创建实例目录',async t=>{
  const root=temporary(t),child=join(root,'child'),link=join(root,'alias');
  mkdirSync(child);
  mkdirSync(join(child,'nested'));
  symlinkSync(child,link,process.platform==='win32'?'junction':'dir');
  const cwd=process.cwd();
  process.chdir(root);
  try{
    for(const home of ['child',child+sep+'..',link,join(link,'nested')]){
      await assert.rejects(async()=>{
        const app=await openReady({home});
        await app.close();
      },/用户目录/);
      assert.equal(existsSync(join(resolve(home),'.revive-ready')),false);
    }
  }finally{process.chdir(cwd)}
  const valid=await openReady({home:child+sep});
  await valid.close();
});

test('即使目录权限合规也要拒绝只读关键文件，不更改属性或内容',t=>{
  const home=temporary(t),dir=join(home,'.revive-ready'),file=join(dir,'store.sqlite');
  privateDir(dir);
  writeFileSync(file,'private-sentinel',{mode:0o600});
  assert.match(run(home,root,0),/已有关键文件/);
  chmodSync(file,0o400);
  try{
    assert.equal(statSync(file).mode&0o222,0);
    assert.match(run(home,root,1),/✗ 数据目录/);
    assert.equal(statSync(file).mode&0o222,0);
    assert.equal(readFileSync(file,'utf8'),'private-sentinel');
  }finally{chmodSync(file,0o600)}
});

test('只核对私有文件元数据，保留伪数据库和密钥，拒绝旁路文件硬链接',t=>{
  const home=temporary(t),dir=join(home,'.revive-ready');
  privateDir(dir);
  for(const file of ['store.sqlite','store.sqlite.ai-key'])
    writeFileSync(join(dir,file),'private-sentinel',{mode:0o600});
  assert.match(run(home,root,0),/已有关键文件/);
  assert.equal(existsSync(join(dir,'instance.sqlite')),false);
  linkSync(join(dir,'store.sqlite'),join(dir,'defense.sqlite-wal'));
  assert.match(run(home,root,1),/✗ 数据目录/);
  for(const file of ['store.sqlite','store.sqlite.ai-key'])
    assert.equal(readFileSync(join(dir,file),'utf8'),'private-sentinel');
});

test('交接包与便携包严格区分，固定清单拒绝越界条目、缺件和运行时损坏',t=>{
  const home=temporary(t),dir=join(home,'交接 副本');
  stage(dir);
  const sums=join(dir,'SHA256SUMS');
  const original=readFileSync(sums,'utf8');
  assert.match(run(home,dir,0),/交接目录/);
  writeFileSync(sums,original+hash('private-sentinel')+'  ../private-sentinel\n');
  assert.match(run(home,dir,1),/✗ 发布文件/);
  writeFileSync(sums,original);
  const runtime=join(dir,'runtime');
  mkdirSync(runtime);
  assert.match(run(home,dir,1),/✗ 发布文件/);
  writeFileSync(join(runtime,'node.exe'),'test-runtime');
  writeFileSync(join(runtime,'LICENSE'),'test-license');
  writeFileSync(sums,original+hash('test-runtime')+'  runtime/node.exe\n'+hash('test-license')+'  runtime/LICENSE\n');
  assert.match(run(home,dir,0),/Windows 便携包/);
  writeFileSync(join(runtime,'node.exe'),'modified');
  assert.match(run(home,dir,1),/✗ 发布文件/);
  assert.equal(existsSync(join(home,'.revive-ready')),false);
});

test('即使重写包内摘要也拒绝与安装器不同的商城包，损坏候选清单不打印内部错误',t=>{
  const home=temporary(t),dir=join(home,'archive');
  stage(dir);
  const path=join(dir,'server/shop.tgz');
  const bytes=readFileSync(path);
  const archive=gunzipSync(bytes);
  archive[512]^=1;
  const changed=gzipSync(archive);
  writeFileSync(path,changed);
  const sums=join(dir,'SHA256SUMS');
  writeFileSync(sums,readFileSync(sums,'utf8').replace(hash(bytes),hash(changed)));
  assert.match(run(home,dir,1),/✗ 发布文件/);
  writeFileSync(join(dir,'Revive_Defense/staging/candidate.json'),'private-sentinel');
  assert.match(run(home,dir,1),/✗ 版本清单/);
  assert.equal(existsSync(join(home,'.revive-ready')),false);
});
