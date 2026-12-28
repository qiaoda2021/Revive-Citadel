import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync,
  linkSync,symlinkSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {shop} from '../../../../Citadel_Workbench/live/shop.mjs';
import {derive,rehearse,samples} from './blueprint.mjs';

const cli=join(import.meta.dirname,'revive-schema.mjs');
const id='office-shop',origin='https://office.example.test';
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
function fixture(t,alter=''){
  const dir=mkdtempSync(join(tmpdir(),'revive-schema-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'本机 备份#1%.sqlite'),out=join(dir,'new.json');
  const db=new DatabaseSync(file);
  try{
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,role TEXT);"+
      "INSERT INTO users VALUES (1,'private-owner','owner'),(2,'private-member','member');"+
      "CREATE TABLE ai_settings(secret TEXT); INSERT INTO ai_settings VALUES ('private-config');");
    const store=shop(db);
    const owner={role:'owner',id:1},member={role:'member',id:2};
    store.write(owner,'product',{name:'private-item',cents:2741,stock:4,active:true},{});
    store.write(member,'order',store.read(member).products[0],{});
    store.write(member,'return',{id:1,reason:'private-return'},{});
    if(alter)db.exec(alter);
  }finally{db.close()}
  return {dir,file,out};
}

function run(args,success=false){
  const result=spawnSync(process.execPath,[cli,...args],{windowsHide:true,encoding:'utf8',timeout:15000});
  assert.ifError(result.error);
  assert.equal(result.status,success?0:1,result.stderr);
  assert.doesNotMatch(result.stdout+result.stderr,/private-|revive-schema-|office\.example|\.sqlite|ERR_SQLITE/);
  if(!success)assert.match(result.stderr,/导出失败/);
}

test('从已关闭的 Revive WAL 模式备份导出白名单，既不创建附属文件也不复制业务行',t=>{
  const {dir,file,out}=fixture(t);
  const hash=digest(file),before=lstatSync(file,{bigint:true});
  assert.equal(readdirSync(dir).length,1);
  run([file,id,origin,out,'35'],true);
  const source=JSON.parse(readFileSync(out,'utf8'));
  assert.deepEqual(source,{site:{id,origin},entities:samples[0].entities,settings:{maxPriceDrop:35}});
  const {rules}=derive(source);
  assert.ok(rehearse(source,rules).ok);
  assert.equal(readdirSync(dir).length,2);
  const second=join(dir,'no-settings.json');
  run([file,id,origin,second],true);
  assert.deepEqual(JSON.parse(readFileSync(second,'utf8')),{...source,settings:{}});
  assert.equal(digest(file),hash);
  const after=lstatSync(file,{bigint:true});
  for(const field of ['ino','size','mtimeNs','ctimeNs'])assert.equal(after[field],before[field]);
  assert.equal(readdirSync(dir).length,3);
  if(process.platform!=='win32')assert.equal(lstatSync(out).mode&0o077,0);
  const saved=digest(out);
  run([file,id,origin,out,'42']);
  assert.equal(digest(out),saved);
});

test('拒绝不完整商城、未知表或列、同名视图和错误外键，不生成档案',t=>{
  for(const sql of [
    'DROP TABLE favorites',
    'PRAGMA foreign_keys=OFF; DROP TABLE users',
    ...['user_id INTEGER PRIMARY KEY','id INTEGER','id TEXT PRIMARY KEY',
      'id INTEGER, PRIMARY KEY(id,name)','id INTEGER, PRIMARY KEY(name,id)']
      .map(key=>'PRAGMA foreign_keys=OFF; DROP TABLE users; CREATE TABLE users(name TEXT,role TEXT,'+key+')'),
    'CREATE TABLE extra(value TEXT)',
    'ALTER TABLE orders ADD COLUMN other INTEGER',
    'ALTER TABLE orders RENAME COLUMN status TO other',
    'DROP TABLE favorites; CREATE VIEW favorites AS SELECT uid,product FROM orders',
    'DROP TABLE favorites; CREATE TABLE favorites(uid INTEGER NOT NULL,product INTEGER NOT NULL,PRIMARY KEY(uid,product)) STRICT'
  ]){
    const {file,out,dir}=fixture(t,sql);
    const before=digest(file);
    run([file,id,origin,out]);
    assert.equal(readdirSync(dir).length,1);
    assert.equal(digest(file),before);
  }
});

test('拒绝缺失或损坏的库、错误域名、非法参数与残留附属文件',t=>{
  const {dir,file,out}=fixture(t);
  const hash=digest(file);
  const missing=join(dir,'missing.sqlite');
  for(const args of [[missing,id,origin,out],[file,id,origin],[file,id,origin,out,'0'],
    [file,id,origin,out,'100'],[file,id,origin,out,'5e1'],[file,id,'http://private-host',out],
    [file,'bad/id',origin,out],[file,id,origin,join(dir,'wrong.txt')]]){
    run(args);
    assert.equal(readdirSync(dir).length,1);
  }
  for(const suffix of ['-wal','-shm','-journal']){
    const sidecar=file+suffix;
    writeFileSync(sidecar,'private-sidecar');
    run([file,id,origin,out]);
    assert.equal(readFileSync(sidecar,'utf8'),'private-sidecar');
    unlinkSync(sidecar);
  }
  writeFileSync(missing,'private-not-a-database');
  run([missing,id,origin,out]);
  assert.equal(digest(file),hash);
  assert.equal(readdirSync(dir).length,2);
});

test('拒绝硬链接与链接目录，不能从别名读入或写出',t=>{
  const {dir,file,out}=fixture(t);
  const alias=join(dir,'linked.sqlite');
  linkSync(file,alias);
  run([alias,id,origin,out]);
  unlinkSync(alias);
  const link=join(dir,'link');
  symlinkSync(dir,link,process.platform==='win32'?'junction':'dir');
  try{
    run([join(link,'本机 备份#1%.sqlite'),id,origin,out]);
    run([file,id,origin,join(link,'out.json')]);
  }finally{unlinkSync(link)}
  if(process.platform!=='win32'){
    symlinkSync(file,alias);
    run([alias,id,origin,out]);
    unlinkSync(alias);
    symlinkSync(join(dir,'other.json'),out);
    run([file,id,origin,out]);
    unlinkSync(out);
  }
  assert.equal(readdirSync(dir).length,1);
});
