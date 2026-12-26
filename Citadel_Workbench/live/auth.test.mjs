import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {accounts} from './auth.mjs';

function fixture(t,secure=true) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const auth=accounts(db,secure);
  function client() {
    const req={headers:{}};
    let header='';
    const res={setHeader(name,value) {
      assert.equal(name,'Set-Cookie');
      header=value;
      req.headers.cookie=value.split(';')[0];
    }};
    return {
      login:(action,name,input={})=>auth.login(req,res,action,{name,password:'local-test-only-2026',...input}),
      logout:()=>auth.logout(req,res),
      current:()=>auth.current(req),
      get cookie(){return header}
    };
  }
  return {db,auth,client};
}

test('公网先开放顾客注册，首位注册者不能成为店主，店主仍需有效初始化码',async t=>{
  const {auth,client,db}=fixture(t);
  const member=client(),owner=client(),key=auth.setupKey;
  const first=await member.login('register','首位顾客',{role:'owner',id:1});
  assert.equal(first.role,'member');
  assert.equal(auth.ownerExists(),false);
  assert.equal(auth.setupKey,key);
  await assert.rejects(member.login('setup','店主'),{status:403});
  await assert.rejects(member.login('setup','店主',{key:'invalid'}),{status:403});
  await assert.rejects(owner.login('setup','首位顾客',{key}),{status:409});
  assert.equal(auth.setupKey,key);
  const created=await owner.login('setup','真正店主',{key});
  assert.equal(created.role,'owner');
  assert.notEqual(created.id,first.id);
  assert.equal(member.current().role,'member');
  assert.equal(auth.setupKey,'');
  await assert.rejects(member.login('setup','其他店主',{key}),{status:403});
  assert.equal(db.prepare("SELECT count(*) AS n FROM users WHERE role='owner'").get().n,1);
});

test('初始化完成前重启可载入原码，完成后不再接受该码',async t=>{
  const {auth,db}=fixture(t);
  const key=auth.setupKey;
  const resumed=accounts(db,true,key);
  assert.equal(resumed.setupKey,key);
  const req={headers:{}},res={setHeader(){}};
  const data={name:'店主',password:'local-test-only-2026',key};
  await resumed.login(req,res,'setup',data);
  const final=accounts(db,true,key);
  assert.equal(final.setupKey,'');
  await assert.rejects(final.login(req,res,'setup',{...data,name:'另一店主'}),{status:403});
});

test('只有首次设置可成为店主，注册无需额外凭证，角色由服务端决定', async t=>{
  const {auth,client,db}=fixture(t);
  const owner=client(),member=client(),key=auth.setupKey;
  await assert.rejects(member.login('setup','其他人',{key:'invalid'}),{status:403});
  assert.equal((await owner.login('setup','店主',{key})).role,'owner');
  assert.equal(auth.setupKey,'');
  assert.equal(accounts(db,true).setupKey,'');
  await assert.rejects(member.login('setup','其他人',{key}),{status:403});
  const user=await member.login('register','顾客甲',{role:'owner',key,id:1});
  assert.equal(user.role,'member');
  assert.equal(member.current().role,'member');
  assert.equal(owner.current().role,'owner');
  await assert.rejects(member.login('register','店主'),{status:409});
  assert.equal(member.current().id,user.id);
});

test('HTTPS 登录令牌轮换、过期和注销，数据库不保存会话明文',async t=>{
  const {auth,client,db}=fixture(t);
  const c=client();
  await c.login('setup','店主',{key:auth.setupKey});
  const first=c.cookie;
  assert.match(first,/^__Host-revive=[\w-]{43}; Path=\/; SameSite=Strict; HttpOnly; Max-Age=28800; Secure$/);
  assert.notEqual(db.prepare('SELECT digest FROM sessions').get().digest,first.split(';')[0].split('=')[1]);
  await assert.rejects(c.login('login','店主',{password:'invalid-test-password'}),{status:401});
  await c.login('login','店主');
  assert.notEqual(c.cookie,first);
  assert.equal(auth.current({headers:{cookie:first.split(';')[0]}}),undefined);
  assert.equal(c.current().role,'owner');
  db.exec('UPDATE sessions SET expires=0');
  assert.equal(c.current(),undefined);
  await c.login('login','店主');
  c.logout();
  assert.match(c.cookie,/Max-Age=0; Secure$/);
  assert.equal(c.current(),undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0);
});

test('首次设置并发、同名并发只允许一次成功，本机模式保留原 Cookie',async t=>{
  const {auth,client,db}=fixture(t,false);
  const a=client(),b=client();
  await assert.rejects(a.login('register','本机顾客'),{status:403});
  const key=auth.setupKey;
  const statuses=async requests=>(await Promise.allSettled(requests))
    .map(r=>r.status==='fulfilled'?200:r.reason.status).sort();
  assert.deepEqual(await statuses([a.login('setup','第一位',{key}),b.login('setup','第二位',{key})]),[200,409]);
  assert.deepEqual(await statuses([a.login('register','顾客乙'),b.login('register','顾客乙')]),[200,409]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n,2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='owner'").get().n,1);
  assert.match(a.cookie||b.cookie,/^revive_local=/);
  assert.doesNotMatch(a.cookie||b.cookie,/; Secure/);
});

test('限制同时执行的密码派生，完成后可恢复登录',async t=>{
  const {auth,client}=fixture(t);
  await client().login('setup','店主',{key:auth.setupKey});
  const jobs=[client().login('login','店主'),client().login('login','店主')];
  await assert.rejects(client().login('login','店主'),{status:429});
  await Promise.all(jobs);
  assert.equal((await client().login('login','店主')).role,'owner');
});

test('会话写入失败时回退新店主且保留初始化码',async t=>{
  const {auth,db,client}=fixture(t);
  const c=client(),key=auth.setupKey;
  db.exec("CREATE TRIGGER fail_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT,'test failure'); END");
  await assert.rejects(c.login('setup','店主',{key}),/test failure/);
  assert.equal(c.cookie,'');
  assert.equal(auth.ownerExists(),false);
  assert.equal(auth.setupKey,key);
  db.exec('DROP TRIGGER fail_session');
  assert.equal((await c.login('setup','店主',{key})).role,'owner');
});
