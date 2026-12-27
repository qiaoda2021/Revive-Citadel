import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {siteProfile} from './profile.mjs';
import {example,site,viewsFor} from './stationery.mjs';
import {checkContract} from './compatibility.mjs';
import {trial} from './trial.mjs';

const ipv4={id:'ip-2',origin:'https://192.0.2.20',fixedIPv4:'192.0.2.20'};
const check=fileURLToPath(new URL('./check.mjs',import.meta.url));
const cli=(args,input)=>spawnSync(process.execPath,[check,...args],{encoding:'utf8',input,timeout:12000,
  env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}});

test('站点配置为独立冻结副本，严格保持域名和显式 IPv4 选项',()=>{
  for(const input of [site,ipv4,{id:'a1',origin:'https://shop.example.test:8443'},
    {id:'a'+'1'.repeat(19),origin:site.origin}]){
    const profile=siteProfile(input);
    assert.ok(Object.isFrozen(profile));
    assert.notEqual(profile,input);
    assert.deepEqual(profile,input);
    assert.throws(()=>{profile.id='changed'});
  }
});

test('拒绝错误 id、未知字段、取值器、继承配置与任意上游',()=>{
  for(const id of [null,true,1,{},'x','a'+'1'.repeat(20),'Shop','-a','1a','ab_c','a/b','ab\n','小店']){
    assert.throws(()=>siteProfile({...site,id}));
  }
  for(const field of ['url','port','path','upstream','host','secret','cookie','available','historyFile',Symbol('field')]){
    assert.throws(()=>siteProfile({...site,[field]:'example.test'}));
  }
  let accessed=false;
  for(const input of [null,[],{},Object.create(site),{...site,fixedIPv4:undefined},
    Object.defineProperty({...site},'secret',{value:'private'}),
    {id:'ab',get origin(){accessed=true;return site.origin}}]){
    assert.throws(()=>siteProfile(input));
  }
  assert.equal(accessed,false);
});

test('站点校验复用 HTTPS 来源与固定 IP 约束，拒绝路径、默认端口、通配和歧义地址',()=>{
  for(const origin of ['https://localhost','https://127.0.0.1','https://*.example.test','http://second.example.test',
    site.origin+':443',site.origin+'/',site.origin+'?q=1','https://user@second.example.test',ipv4.origin]){
    assert.throws(()=>siteProfile({...site,origin}));
  }
  for(const input of [{...ipv4,fixedIPv4:'192.0.2.19'},{...ipv4,origin:ipv4.origin+':8443'},
    {...ipv4,origin:'https://127.0.0.1',fixedIPv4:'127.0.0.1'},
    {...ipv4,origin:'https://192.0.2.020',fixedIPv4:'192.0.2.020'}]){
    assert.throws(()=>siteProfile(input));
  }
});

test('第二家文具店从独立数据结构映射，区分顾客、访客与店主',()=>{
  const a=viewsFor(81).shop,b=viewsFor(82).shop;
  assert.deepEqual(a.orders.map(o=>o.uid),[81]);
  assert.deepEqual(b.orders.map(o=>o.uid),[82]);
  assert.deepEqual(a.favorites,[302]);
  assert.deepEqual(b.favorites,[301]);
  assert.equal(a.orders[0].cents,2100);
  assert.equal(a.products[0].cents,2500);
  assert.equal(viewsFor(null).shop.orders.length,0);
  assert.equal(viewsFor(null).shop.products.length,2);
  assert.equal(viewsFor(90).shop.products.length,3);
  assert.equal(viewsFor(90).shop.customers.length,2);
  assert.throws(()=>viewsFor('owner'));
  assert.equal(checkContract(example()).status,'compatible');
});

test('必需的访客样本缺失时不通过，缺少顾客、店主或正例时明确标出范围',()=>{
  for(const role of ['guest','member','owner']){
    const sample=example();
    delete sample.samples[role];
    assert.equal(checkContract(sample).status,role==='guest'?'incompatible':'partial');
  }
  const empty=example();
  empty.samples.member.shop.orders=[];
  empty.samples.guest.shop.products=[];
  assert.equal(checkContract(empty).checks.filter(c=>c.status==='missing').length,2);
});

test('不兼容的路由、角色、会话、订单和字段不会被降级为部分支持',()=>{
  for(const change of [
    p=>{p.routes.shop='GET /other'},p=>{p.routes.session='https://other.example.test'},
    p=>{p.site.port=1234},p=>{p.samples.manager={}},p=>{p.samples.member.session.online=false},
    p=>{p.samples.member.session.user.role='owner'},p=>{p.samples.owner.session.user.id=81},
    p=>{p.samples.guest.shop.customers=p.samples.owner.shop.customers},
    p=>{p.samples.member.shop=viewsFor(82).shop},p=>{p.samples.member.shop.orders[0].customer='他人'},
    p=>{p.samples.owner.shop.products[0].gift=true},p=>{p.samples.member.shop=null},
    p=>{p.samples.guest.shop.products[0].active=false},p=>{p.samples.member.session.user={}},
    p=>{p.samples.member.session.extra='x'.repeat(8192)},
    p=>{p.samples.member.shop.favorites=Array(2200000).fill(1)}
  ]){
    const sample=example();
    change(sample);
    assert.equal(checkContract(sample).status,'incompatible');
  }
});

test('本机双服务检查经过真实代理，含 401、403、502、503 及撤销会话',async()=>{
  const result=await trial();
  assert.equal(result.status,'compatible');
  for(const item of ['入口隔离','两名顾客','店主权限','错发订单','故障分类','会话失效'])
    assert.equal(result.checks.find(c=>c.item===item)?.status,'pass');
  assert.doesNotMatch(JSON.stringify(result),/192\.0\.2|纸鹤|阿榆|小竹|example\.test|__Host-revive/);
});

test('命令行可以生成模板并离线检查，通过、部分、失败使用不同退出码',()=>{
  const template=cli(['--sample']);
  assert.equal(template.status,0);
  assert.deepEqual(JSON.parse(template.stdout),example());
  const ok=cli(['--stdin','--json'],template.stdout);
  assert.equal(ok.status,0);
  assert.equal(JSON.parse(ok.stdout).status,'compatible');
  const partial=example();
  delete partial.samples.member;
  const missing=cli(['--stdin','--json'],JSON.stringify(partial));
  assert.equal(missing.status,2);
  assert.equal(JSON.parse(missing.stdout).status,'partial');
  const bad=cli(['--incompatible','--json']);
  assert.equal(bad.status,1);
  const result=JSON.parse(bad.stdout);
  assert.equal(result.status,'incompatible');
  assert.deepEqual(result.checks.filter(c=>c.status==='fail').map(c=>c.item),['商城路由','顾客商城']);
  assert.match(result.checks.find(c=>c.item==='顾客商城').detail,/uid 和 customer/);
});

test('命令行不接受目标地址，拒绝错误编码和多余信息，输出不含样本或错误原文',()=>{
  const marked=example();
  marked.site.origin='https://private.example.test';
  marked.samples.member.shop.orders[0].customer='禁止回显';
  for(const input of ['{"private":','{"private":"禁止回显"}',Buffer.from([0xff,0x7b]),JSON.stringify(marked)]){
    const result=cli(['--stdin','--json'],input);
    assert.equal(result.status,1);
    assert.equal(JSON.parse(result.stdout).status,'incompatible');
    assert.doesNotMatch(result.stdout+result.stderr,/禁止回显|private|example\.test|小竹|方格|SyntaxError|TypeError/);
  }
  const unknown=cli(['--upstream','https://private.example.test']);
  assert.equal(unknown.status,1);
  assert.doesNotMatch(unknown.stdout+unknown.stderr,/private|example\.test/);
});
