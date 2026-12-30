// One disposable Ubuntu runner. No target, credential, path or policy arguments.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {chownSync,lstatSync,readdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {request} from 'node:https';

const site='rv-abcdef012345', name='shop.revive.example.edu', origin='https://'+name;
const home='/root/revive-ci', credentials='/etc/revive-shops/'+site;
const store='/var/lib/revive-'+site+'-store', agent='/var/lib/revive-'+site+'-agent';
const files=[[store,store+'/store.sqlite'],[agent,agent+'/defense.sqlite']];
const seedFile=home+'/client-seed.json', snapshotFile=home+'/client-snapshot.json';
const ownerName='演练店主', customerName='演练顾客';
const password=()=>randomBytes(24).toString('base64url');
let phase='runner';

function directory(path) {
  const st=lstatSync(path);
  assert.ok(st.isDirectory()&&realpathSync(path)===path&&(st.mode&0o7777)===0o700);
  return st;
}

function regular(path,uid=0) {
  const st=lstatSync(path);
  assert.ok(st.isFile()&&st.nlink===1&&st.uid===uid&&(st.mode&0o7777)===0o600&&st.size>0);
  return st;
}

function save(path,value) {
  writeFileSync(path,JSON.stringify(value),{flag:'wx',mode:0o600,flush:true});
}

function load(path) {
  regular(path);
  return JSON.parse(readFileSync(path,'utf8'));
}

async function seed() {
  phase='empty private stores';
  assert.equal(realpathSync(credentials),credentials);
  assert.equal(regular(credentials+'/revive-ai').size,32);
  process.env.CREDENTIALS_DIRECTORY=credentials;
  const owners=files.map(([dir])=>{
    const st=directory(dir);
    assert.ok(st.uid>0&&st.gid>0);
    assert.deepEqual(readdirSync(dir),[]);
    return st;
  });
  assert.notEqual(owners[0].uid,owners[1].uid);
  assert.notEqual(owners[0].gid,owners[1].gid);
  const owner={name:ownerName,password:password()};
  save(seedFile,owner);
  for(const [,file] of files)writeFileSync(file,'',{flag:'wx',mode:0o600});

  phase='offline owner';
  const {workspace}=await import('../../../../Citadel_Workbench/live/server.mjs');
  const {createHistory}=await import('../../../history.mjs');
  const {server,auth}=workspace({filename:files[0][1],origin,interval:0,ai:{}});
  try {
    let cookie;
    const res={setHeader(_,value){cookie=value.split(';')[0]}};
    const user=await auth.login({headers:{}},res,'setup',{...owner,key:auth.setupKey});
    assert.ok(user.role==='owner'&&user.name===ownerName&&!auth.setupKey);
    auth.logout({headers:{cookie}},res);
  } finally {
    // workspace owns the DB and closes it on 'close'. Never listen for HTTP.
    await new Promise(resolve=>server.close(resolve));
  }
  const history=createHistory(files[1][1]);
  try {assert.equal(history.read(24).total,0)} finally {history.close()}
  for(const [index,[dir,file]] of files.entries()) {
    const {uid,gid}=owners[index];
    assert.deepEqual(readdirSync(dir),[file.slice(dir.length+1)]);
    regular(file);
    chownSync(file,uid,gid);
    assert.equal(regular(file,uid).gid,gid);
  }
}

// Each request opens a fresh direct TLS connection. Numeric dial address only.
// No DNS, redirects, environment CA, upstream selector or automatic POST retry.
function local(path,status=200,session,body) {
  phase=path;
  const data=body===undefined?undefined:Buffer.from(JSON.stringify(body));
  const headers={Host:name};
  if(session)headers.Cookie=session.cookie;
  if(data) {
    headers.Origin=origin;
    headers['Content-Type']='application/json';
    headers['Content-Length']=data.length;
    if(session)headers['X-Revive-User']=String(session.user.id);
  }
  return new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port:443,family:4,servername:name,agent:false,
      ca:readFileSync(home+'/tls.crt'),rejectUnauthorized:true,lookup(){throw Error()},
      method:data?'POST':'GET',path,headers,signal:AbortSignal.timeout(8000)},async res=>{
      try {
        assert.ok(res.socket.authorized&&res.socket.remoteAddress==='127.0.0.1');
        assert.equal(res.statusCode,status);
        const parts=[];
        let length=0;
        for await(const part of res) {
          assert.ok((length+=part.length)<=1024*1024);
          parts.push(part);
        }
        assert.ok(res.complete);
        resolve({headers:res.headers,bytes:Buffer.concat(parts)});
      } catch(error) {
        res.destroy();
        reject(error);
      }
    });
    req.on('error',reject);
    req.end(data);
  });
}

async function api(path,session,body,status=200) {
  const {headers,bytes}=await local('/api/revive/'+path,status,session,body);
  assert.equal(headers['x-revive-site'],site);
  assert.equal(headers['cache-control'],'no-store');
  assert.match(headers['content-type'],/^application\/json(?:;\s*charset=utf-8)?$/i);
  const result=JSON.parse(bytes.toString());
  if(path==='session'){
    assert.equal(headers['x-revive-defense'],'1');
    if(result.user?.role==='owner')assert.match(headers['x-revive-view'],/^[0-9a-f]{32}$/);
    else assert.equal(headers['x-revive-view'],undefined);
  }
  if(path==='login'||path==='register') {
    const cookies=headers['set-cookie'];
    assert.equal(cookies.length,1);
    assert.match(cookies[0],/^__Host-revive=[\w-]{43}; Path=\/; SameSite=Strict; HttpOnly; Max-Age=28800; Secure$/);
    assert.equal(result.user.name,body.name);
    assert.equal(result.user.role,path==='login'?'owner':'member');
    assert.ok(Number.isSafeInteger(result.user.id)&&result.user.id>0);
    return {cookie:cookies[0].split(';')[0],user:result.user};
  }
  assert.equal(headers['set-cookie'],undefined);
  if(status!==200)assert.equal(typeof result.error,'string');
  return result;
}

async function identity(session) {
  assert.deepEqual(await api('session',session),{online:true,ai:false,setup:false,user:session?.user??null});
}

async function root() {
  assert.equal((await local('/')).bytes.toString(),'revive-ci-root');
}

async function pages() {
  const source=path=>readFileSync(new URL(path,import.meta.url));
  assert.deepEqual((await local('/revive')).bytes,source('../../../../Citadel_Workbench/live/index.html'));
  for(const asset of ['index.html','app.js','app.css']) {
    const response=await local('/revive/security/'+(asset==='index.html'?'':asset));
    const original=source('../../../console/'+asset);
    if(asset==='index.html') {
      const html=original.toString().replaceAll('"/revive/app.','"/revive/security/app.');
      assert.ok(html.includes('只读')&&html.includes('/revive/security/app.js'));
      assert.equal(response.bytes.toString(),html);
    } else assert.deepEqual(response.bytes,original);
  }
}

async function historyOf(owner) {
  const {hours,truncated,total,latest,counts}=await api('defense?hours=24',owner);
  assert.ok(hours===24&&truncated===false&&total===latest.length&&counts.request===total);
  return latest;
}

async function exercise() {
  const credentials=load(seedFile);
  assert.equal(credentials.name,ownerName);
  assert.ok(!lstatSync(snapshotFile,{throwIfNoEntry:false}));
  await root();
  await pages();
  await identity();
  const owner=await api('login',null,credentials);
  const member=await api('register',null,{name:customerName,password:password()});
  assert.notEqual(owner.user.id,member.user.id);
  await identity(owner);
  await identity(member);
  await api('defense',null,undefined,401);
  await api('defense',member,undefined,403);
  const empty=await api('shop',owner);
  assert.deepEqual(empty.products,[]);
  assert.deepEqual(empty.orders,[]);

  const listing={name:'方格本',cents:650,stock:1,active:true};
  await api('product',owner,listing);
  const [product]=(await api('shop',member)).products;
  const {id,version}=product;
  assert.deepEqual(product,{...listing,id,version:1});
  await api('favorite',member,{id,saved:true});
  await api('order',member,{id,version});
  const placed=await api('shop',member);
  assert.deepEqual(placed.products,[{...product,stock:0,version:2}]);
  assert.equal(placed.orders.length,1);
  const [order]=placed.orders;
  assert.deepEqual(order,{id:order.id,product:id,uid:member.user.id,customer:customerName,
    at:order.at,name:listing.name,cents:listing.cents,status:'placed',reason:''});

  const changed={...placed.products[0],cents:750};
  await api('product',owner,changed);
  const repriced=await api('shop',member);
  assert.deepEqual(repriced.products,[{...changed,version:3}]);
  assert.deepEqual(repriced.orders,[order]);
  const reason='需要横线本';
  await api('return',member,{id:order.id,reason});
  const pending=await api('shop',owner);
  assert.equal(pending.orders[0].id,order.id);
  assert.equal(pending.orders[0].status,'requested');
  assert.equal(pending.products[0].stock,0);
  await api('decision',owner,{id:order.id,accept:true});
  const shop=await api('shop',member);
  assert.deepEqual(shop,{products:[{...changed,stock:1,version:4}],
    orders:[{...order,status:'returned',reason}],favorites:[id],customers:[]});
  const management=await api('shop',owner);
  const {check,...returned}=management.orders[0];
  assert.ok(check&&Array.isArray(check.findings));
  assert.deepEqual(returned,shop.orders[0]);
  assert.deepEqual(management.customers,[{id:member.user.id,name:customerName}]);
  assert.deepEqual(management.products,shop.products);
  assert.deepEqual(management.favorites,[]);
  assert.equal(management.orders.length,1);
  assert.deepEqual(await api('shop'),{products:shop.products,orders:[],customers:[],favorites:[]});

  // Exactly one intentionally unsupported time range. The history read flushes
  // the writer before the runner restarts or terminates the agent.
  const before=await historyOf(owner);
  assert.equal(before.length,0);
  await api('state?hours=12',owner,undefined,400);
  const events=await historyOf(owner);
  assert.equal(events.length,before.length+1);
  assert.ok(events[0].kind==='request'&&events[0].group==='invalid'&&events[0].status===400);
  save(snapshotFile,{owner,member,shop,management,events});
}

async function recover() {
  const {owner,member,shop,management,events}=load(snapshotFile);
  await root();
  // Keep both original secure sessions. No re-login or business writes.
  await identity(owner);
  await identity(member);
  assert.deepEqual(await api('shop',member),shop);
  assert.deepEqual(await api('shop',owner),management);
  assert.deepEqual(await historyOf(owner),events);
}

async function paused() {
  await root();
  for(const path of ['/api/revive/session','/revive','/revive/security/']) {
    const {headers}=await local(path,503);
    assert.equal(headers['x-revive-maintenance'],site);
    assert.equal(headers['cache-control'],'no-store');
    assert.equal(headers['x-revive-defense'],undefined);
    assert.equal(headers['x-revive-site'],undefined);
    assert.equal(headers['set-cookie'],undefined);
  }
}

function final() {
  phase='offline continuity';
  const {owner,member,shop,management,events}=load(snapshotFile);
  for(const [dir,file] of files) {
    const {uid,gid}=directory(dir);
    assert.ok(uid>0&&gid>0&&regular(file,uid).gid===gid);
    for(const suffix of ['-wal','-shm','-journal'])assert.ok(!lstatSync(file+suffix,{throwIfNoEntry:false}));
  }
  // Immutable reads avoid creating root-owned WAL sidecars in service state.
  // No passwords, cookies or business values are passed via arguments or logs.
  const query=String.raw`import json, sqlite3, sys
from contextlib import closing

def read(path, queries):
    with closing(sqlite3.connect('file:'+path+'?mode=ro&immutable=1', uri=True)) as db:
        db.execute('PRAGMA trusted_schema=OFF')
        if db.execute('PRAGMA quick_check').fetchall()!=[('ok',)] or db.execute('PRAGMA foreign_key_check').fetchone():
            raise ValueError()
        db.row_factory=sqlite3.Row
        return [[dict(row) for row in db.execute(sql)] for sql in queries]

print(json.dumps(read(sys.argv[1], [
    'SELECT id,name,role FROM users ORDER BY id',
    'SELECT * FROM products',
    'SELECT * FROM orders',
    'SELECT * FROM favorites',
    'SELECT * FROM return_checks',
    'SELECT uid FROM sessions ORDER BY uid'
])+read(sys.argv[2], [
    'SELECT id,at,kind,category AS "group",status,version FROM blocks ORDER BY at DESC,id DESC',
    'SELECT id FROM retention'
])))`;
  const [users,products,orders,favorites,checks,sessions,history,loss]=JSON.parse(execFileSync(
    '/usr/bin/python3',['-IB','-c',query,...files.map(([,file])=>file)],
    {stdio:'pipe',timeout:10000,maxBuffer:65536,encoding:'utf8'}));
  assert.deepEqual(users,[owner.user,member.user]);
  assert.deepEqual(products,[{...shop.products[0],active:1}]);
  const {customer,...order}=shop.orders[0];
  assert.equal(customer,member.user.name);
  assert.deepEqual(orders,[order]);
  assert.deepEqual(favorites,[{uid:member.user.id,product:order.product}]);
  const {check}=management.orders[0];
  assert.deepEqual(checks,[{order_id:order.id,...check,findings:JSON.stringify(check.findings)}]);
  assert.deepEqual(sessions,[{uid:owner.user.id},{uid:member.user.id}]);
  assert.deepEqual(history,events);
  assert.deepEqual(loss,[]);
}

async function main() {
  const actions={seed,exercise,recover,paused,final};
  const [command,...extra]=process.argv.slice(2);
  assert.ok(Object.hasOwn(actions,command)&&!extra.length);
  const env=process.env;
  assert.ok(process.platform==='linux'&&process.getuid()===0&&process.geteuid()===0&&
    process.versions.node.startsWith('24.')&&env.REVIVE_EPHEMERAL_CI==='revive-ubuntu-24.04'&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.RUNNER_OS==='Linux'&&
    env.GITHUB_WORKSPACE==='/home/runner/work/Revive-Citadel/Revive-Citadel'&&
    env.NODE_USE_ENV_PROXY!=='1');
  process.umask(0o077);
  assert.equal(directory(home).uid,0);
  await actions[command]();
  console.log('Revive isolated client passed',command);
}

if(import.meta.main)main().catch(()=>{
  // Assertion diffs and response bodies may include synthetic session material.
  console.error('Revive isolated client failed at',phase);
  process.exitCode=1;
});
