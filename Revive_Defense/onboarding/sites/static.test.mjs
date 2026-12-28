import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,linkSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,
  rmSync,symlinkSync,truncateSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {MAX_BYTES,MAX_ROUTES,normalize,SiteError} from './contract.mjs';
import {buildStatic} from './static.mjs';

const site={id:'paper-public',origin:'https://store.example.test'};
const home='<h1>文具店</h1><script src="https://never-fetch.example.test"></script>';
const script='throw Error("never-execute")';
const sha=data=>createHash('sha256').update(data).digest('hex');
const privateText=/never-|private-|revive-static-|文具店/;
function fixture(t){
  const temp=mkdtempSync(join(tmpdir(),'revive-static-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const root=join(temp,'private-发布目录'),assets=join(root,'assets');
  mkdirSync(root);
  mkdirSync(assets);
  writeFileSync(join(root,'index.html'),home);
  writeFileSync(join(assets,'app.js'),script);
  writeFileSync(join(root,'.env'),'private-config');
  writeFileSync(join(root,'never-list.html'),'private-content');
  return {temp,root,assets};
}

test('静态站只读指定文件，按原始字节摘要；未列出的文件、正文和本机目录不进入清单',t=>{
  const {root,assets}=fixture(t);
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('不应联网')});
  const binary=Buffer.alloc(128*1024+3,0xff);
  binary[65536]=0;
  writeFileSync(join(assets,'logo.webp'),binary);
  writeFileSync(join(assets,'empty.css'),'');
  const before=readdirSync(root,{recursive:true}).sort();
  const paths=['/assets/logo.webp','/assets/empty.css','/','/assets/app.js'];
  const manifest=buildStatic(root,site,paths);
  assert.deepEqual(manifest,{version:1,kind:'static',site,
    routes:[['/',home],['/assets/app.js',script],['/assets/empty.css',''],['/assets/logo.webp',binary]]
      .map(([path,data])=>({method:'GET',path,access:'public',bytes:Buffer.byteLength(data),sha256:sha(data)}))});
  assert.deepEqual(normalize(manifest),manifest);
  assert.deepEqual(buildStatic(root,site,paths.toReversed()),manifest);
  assert.doesNotMatch(JSON.stringify(manifest),privateText);
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(readdirSync(root,{recursive:true}).sort(),before);
  assert.equal(readFileSync(join(root,'index.html'),'utf8'),home);
  assert.equal(readFileSync(join(assets,'app.js'),'utf8'),script);
  assert.deepEqual(readFileSync(join(assets,'logo.webp')),binary);
});

test('同长度内容被改写时只改变对应摘要，未声明文件的变化不影响结果',t=>{
  const {root,assets}=fixture(t);
  const build=()=>buildStatic(root,site,['/','/assets/app.js']);
  const first=build();
  writeFileSync(join(root,'never-list.html'),'new');
  assert.deepEqual(build(),first);
  writeFileSync(join(assets,'app.js'),script.replace('never','NEVER'));
  const next=build();
  assert.deepEqual(next.routes[0],first.routes[0]);
  assert.equal(next.routes[1].bytes,first.routes[1].bytes);
  assert.notEqual(next.routes[1].sha256,first.routes[1].sha256);
});

test('拒绝别名、非法路径、设备、无首页、无效站点和非常规参数，不回显输入',t=>{
  const {root}=fixture(t);
  const reject=(paths,identity=site)=>assert.throws(()=>buildStatic(root,identity,paths),
    e=>e instanceof SiteError&&!privateText.test(e.message)&&!e.cause);
  for(const path of ['/','/index.html','/INDEX.HTML','/.env','/.git/page.html','/a/../index.html',
    '/assets//app.js','/assets/./app.js','/assets\\app.js','/assets/app.js#secret',
    '/assets/app.js?key=private-secret','/assets/%61pp.js','/assets/APP.js','/ASSETS/app.js',
    '/CON.js','/LPT1/page.html','/wrong.exe','/app.js:private-stream','/private-missing.html',
    '//private-host/file.html','https://private-host/file.html','ftp://private-host','/a\0.html',
    '/assets/app.js/','/a./app.js',null,{}])reject(['/',path]);
  for(const list of [[],['/assets/app.js'],null,new Array(1),['/','/assets/app.js','/assets/APP.js'],
    Array(MAX_ROUTES+1).fill('/')])reject(list);
  let read=false;
  reject(Object.defineProperty(['/'],'0',{get(){read=true;return '/'}}));
  assert.equal(read,false);
  for(const input of [{...site,id:'../id'},{...site,extra:'private-config'},
    {...site,origin:'https://192.0.2.1',fixedIPv4:'192.0.2.1'},
    {...site,origin:'https://private-host.example.test/app'}])reject(['/'],input);
  assert.throws(()=>buildStatic('https://private-host.example.test',site,['/']),SiteError);
  assert.throws(()=>buildStatic('//private-host/share',site,['/']),SiteError);
  writeFileSync(join(root,'index.html'),'');
  reject(['/']);
});

test('文件与路径数量边界：允许 48 项和 32 MiB，拒绝任何超额',t=>{
  const {root,assets}=fixture(t);
  const listed=['/'];
  for(let i=1;i<MAX_ROUTES;i++){
    writeFileSync(join(assets,i+'.png'),'');
    listed.push('/assets/'+i+'.png');
  }
  assert.equal(buildStatic(root,site,listed).routes.length,MAX_ROUTES);
  writeFileSync(join(root,'extra.css'),'');
  assert.throws(()=>buildStatic(root,site,[...listed,'/extra.css']),SiteError);
  const index=join(root,'index.html');
  truncateSync(index,MAX_BYTES+1);
  assert.throws(()=>buildStatic(root,site,['/']),SiteError);
  truncateSync(index,MAX_BYTES);
  for(let i=1;i<=3;i++)truncateSync(join(assets,i+'.png'),MAX_BYTES);
  const routes=buildStatic(root,site,listed.slice(0,4)).routes;
  assert.equal(routes.reduce((sum,row)=>sum+row.bytes,0),32*1024*1024);
  writeFileSync(join(assets,'4.png'),'x');
  assert.throws(()=>buildStatic(root,site,listed.slice(0,5)),SiteError);
});

test('拒绝硬链接、目录替身和符号链接，不跟随未列出的链接',t=>{
  const {temp,root,assets}=fixture(t);
  const original=join(temp,'private-source.html');
  writeFileSync(original,'private-source');
  linkSync(original,join(root,'alias.html'));
  assert.throws(()=>buildStatic(root,site,['/','/alias.html']),SiteError);
  mkdirSync(join(root,'directory.html'));
  assert.throws(()=>buildStatic(root,site,['/','/directory.html']),SiteError);
  const via=join(root,'link'),alias=join(temp,'alias');
  const type=process.platform==='win32'?'junction':'dir';
  symlinkSync(assets,via,type);
  symlinkSync(root,alias,type);
  try{
    assert.throws(()=>buildStatic(root,site,['/','/link/app.js']),SiteError);
    assert.throws(()=>buildStatic(alias,site,['/']),SiteError);
    if(process.platform!=='win32'){
      symlinkSync(original,join(root,'a.html'));
      assert.throws(()=>buildStatic(root,site,['/','/a.html']),SiteError);
    }
    assert.equal(buildStatic(root,site,['/']).routes.length,1);
  }finally{
    unlinkSync(via);
    unlinkSync(alias);
  }
});

test('静态 CLI 仅在发布目录之外写全新 JSON，失败无原始错误、路径或秘密',t=>{
  const {temp,root,assets}=fixture(t);
  const output=join(temp,'new.json');
  function run(target,paths,ok=false){
    const result=spawnSync(process.execPath,[join(import.meta.dirname,'static.mjs'),
      root,site.id,site.origin,target,...paths],{encoding:'utf8',windowsHide:true,timeout:15000});
    assert.ifError(result.error);
    assert.equal(result.status,ok?0:1,result.stderr);
    assert.doesNotMatch(result.stdout+result.stderr,privateText);
    assert.equal(result.stdout.includes(root),false);
    assert.equal(result.stderr.includes(temp),false);
  }
  for(const invalid of [join(root,'manifest.json'),join(assets,'manifest.json'),join(temp,'wrong.txt')]){
    run(invalid,['/']);
    assert.equal(existsSync(invalid),false);
  }
  run(output,['/','/private-missing.js']);
  assert.equal(existsSync(output),false);
  run(output,['/','/assets/app.js'],true);
  const saved=readFileSync(output,'utf8');
  assert.deepEqual(JSON.parse(saved),buildStatic(root,site,['/','/assets/app.js']));
  if(process.platform!=='win32')assert.equal(lstatSync(output).mode&0o077,0);
  run(output,['/']);
  assert.equal(readFileSync(output,'utf8'),saved);
});
