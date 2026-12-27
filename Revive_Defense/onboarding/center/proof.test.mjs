// All keys are transient. Pass fake operators, a memory recorder and a fake
// HTTPS transport to every operation. No kit files, DNS, sockets or systemd.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {generateKeyPairSync} from 'node:crypto';
import {join} from 'node:path';
import {canonical,newBinding,validateBinding,receipt,readReceipt,approve,verifyApproval} from './proof.mjs';
import {operate,verifyIngress} from './connect.mjs';

const site={id:'rv-0123456789ab',origin:'https://paper-a.shop'};
const other={id:'rv-abcdef012345',origin:'https://paper-b.shop'};
const day=86_400_000, minute=60_000;
const dna={ok:true,rules:[{id:'orders',passed:true}],checks:1};
const check={title:'本机核验',detail:'检查完成。',passed:true};
const ok={ok:true,checks:[check]};
const guest={online:true,setup:false,user:null,ai:false};
const text=JSON.stringify;

function fixture(at=Date.now()-minute){
  const {binding,privateKey}=newBinding(site,at);
  return {binding,approval:approve(binding,privateKey,dna,at),privateKey};
}

// The synthetic response travels in two chunks. A failure can originate at
// the transport, HTTP headers, session contract or final receipt stage.
function transport({authorized=true,status=200,headers={},body=text(guest),error=false}={}){
  const requests=[];
  function send(options,receive){
    requests.push(options);
    const req=new EventEmitter();
    req.end=()=>{
      if(error)return req.emit('error',Error('模拟连接中断'));
      const bytes=Buffer.from(body);
      const reply=Readable.from([bytes.subarray(0,7),bytes.subarray(7)]);
      reply.statusCode=status;
      reply.socket={authorized};
      reply.headers={
        'x-revive-site':site.id,'x-revive-defense':'1',
        'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers
      };
      receive(reply);
    };
    return req;
  }
  return {requests,send};
}

function operator(t,changes={},response={}){
  t.mock.method(console,'log',()=>{});
  t.mock.method(console,'error',()=>{});
  const calls=[],files=[];
  const {send,requests}=transport(response);
  const ops={};
  for(const action of ['install','inspect','activate','rollback']){
    ops[action]=async args=>{
      calls.push({action,args});
      return Object.hasOwn(changes,action)?changes[action]:ok;
    };
  }
  const run=(action,binding,approval)=>operate(action,binding,ops,{
    approval,record:(name,value)=>files.push({name,value}),
    probe:target=>verifyIngress(target,send)
  });
  return {calls,files,requests,run};
}

test('证明只接受规范站点，拒绝保留域名、路径、端口及无效绑定凭据',()=>{
  assert.equal(canonical(' HTTPS://PAPER-A.SHOP/ '),site.origin);
  for(const invalid of [null,'localhost','127.0.0.1','https://paper.test','shop.example.com',
    'shop.internal','http://paper-a.shop','paper-a.shop:443','paper-a.shop/cart',
    'name@paper-a.shop','paper-a.shop?q=1','*.paper-a.shop']){
    assert.throws(()=>canonical(invalid));
  }
  const {binding,privateKey}=fixture();
  assert.deepEqual(validateBinding(binding),site);
  const wrongType=generateKeyPairSync('x25519').publicKey.export({type:'spki',format:'pem'});
  for(const patch of [
    {version:2},{release:'wrong'},{site:{...site,id:'rv-invalid'}},{site:{...site,id:[site.id]}},
    {site:{...site,port:443}},{site:{...site,origin:site.origin+'/'}},{created:-1},
    {receiptKey:''},{receiptKey:[binding.receiptKey]},{publicKey:''},{publicKey:'invalid'},
    {publicKey:privateKey},{publicKey:wrongType},{publicKey:binding.publicKey+'extra'}
  ])assert.throws(()=>validateBinding({...binding,...patch}));
});

test('安装回执绑定站点、当前安装包、检查结果与种类，只返回审核字段',()=>{
  const {binding,approval}=fixture();
  const issued=receipt(binding,'install',[{...check,extra:'内部字段'}]);
  const encoded=text(issued);
  assert.deepEqual(readReceipt(binding,encoded,'install'),[check]);
  assert.ok(!encoded.includes('内部字段')&&!encoded.includes(binding.receiptKey));
  assert.throws(()=>readReceipt(binding,encoded,'active',approval));
  for(const different of [
    {...binding,site:other},{...binding,site:{...site,origin:other.origin}},
    newBinding(site).binding,newBinding(other).binding,
    {...binding,receiptKey:newBinding(site).binding.receiptKey},
    {...binding,publicKey:newBinding(site).binding.publicKey}
  ])assert.throws(()=>readReceipt(different,encoded,'install'));
  const changed=structuredClone(issued);
  changed.body.checks[0].detail='已修改';
  for(const input of [text(changed),text({...issued,mac:'invalid'}),'{}','{',' '.repeat(32769)]){
    assert.throws(()=>readReceipt(binding,input,'install'));
  }
});

test('回执拒绝空检查、未通过项、超量项和无效文本',()=>{
  const {binding}=fixture();
  for(const checks of [[],Array(49).fill(check),[{...check,passed:false}],[{...check,passed:'true'}],
    [{...check,title:''}],[{...check,detail:'a'.repeat(241)}],[{...check,detail:'两行\n文本'}]]){
    assert.throws(()=>receipt(binding,'install',checks));
  }
  assert.throws(()=>receipt(binding,'unexpected',[check]));
});

test('回执和批准分别核对时间，拒绝超过时钟偏差或已满一天的凭证',()=>{
  const at=Date.now(),{binding,approval}=fixture(at);
  const installed=text(receipt(binding,'install',[check],null,at));
  assert.deepEqual(readReceipt(binding,installed,'install',null,at+day-1),[check]);
  assert.throws(()=>readReceipt(binding,installed,'install',null,at+day));
  assert.throws(()=>readReceipt(binding,installed,'install',null,at-5*minute-1));
  assert.doesNotThrow(()=>verifyApproval(binding,approval,at+day-1));
  assert.throws(()=>verifyApproval(binding,approval,at+day));
  assert.throws(()=>verifyApproval(binding,approval,at-5*minute-1));
  const fresh=text(receipt(binding,'active',[check],approval,at+minute));
  assert.throws(()=>readReceipt(binding,fresh,'active',approval,at+day));
});

test('观察结果必须明确通过，批准绑定签发方、站点和启动范围',()=>{
  const {binding,privateKey,approval}=fixture();
  for(const data of [null,{ok:true,rules:[]},{...dna,ok:1},
    {...dna,rules:[{passed:false}]},{...dna,rules:[{passed:'true'}]}]){
    assert.throws(()=>approve(binding,privateKey,data));
  }
  assert.throws(()=>verifyApproval({...binding,site:other},approval));
  assert.throws(()=>verifyApproval(newBinding(site).binding,approval));
  for(const patch of [{scope:'other'},{dna:'0'.repeat(64)},{site:other},
    {expires:approval.body.expires+1},{extra:true}]){
    assert.throws(()=>verifyApproval(binding,{...approval,body:{...approval.body,...patch}}));
  }
  for(const signature of ['',null,'invalid',approval.signature+'!']){
    assert.throws(()=>verifyApproval(binding,{...approval,signature}));
  }
});

test('生效回执须在批准有效期间签发，重新批准后不能使用旧回执',()=>{
  const at=Date.now(),{binding,privateKey,approval}=fixture(at);
  for(const invalid of [null,{...approval,signature:'invalid'},fixture(at).approval]){
    assert.throws(()=>receipt(binding,'active',[check],invalid,at));
  }
  assert.throws(()=>receipt(binding,'active',[check],approval,at-1));
  assert.throws(()=>receipt(binding,'active',[check],approval,at+day));
  const encoded=text(receipt(binding,'active',[check],approval,at+1));
  const replacement=approve(binding,privateKey,dna,at+1);
  assert.deepEqual(readReceipt(binding,encoded,'active',approval,at+1),[check]);
  assert.throws(()=>readReceipt(binding,encoded,'active',replacement,at+1));
  assert.throws(()=>readReceipt(binding,encoded,'active',null,at+1));
  assert.throws(()=>readReceipt(binding,encoded,'install',null,at+1));
});

test('安装后须另行检查，启动不产出生效回执，验收必须再查服务与本机 HTTPS',async t=>{
  const {binding,approval}=fixture(),op=operator(t);
  await op.run('install',binding);
  assert.deepEqual(op.calls.map(c=>c.action),['install','inspect']);
  assert.equal(op.files.length,1);
  assert.equal(op.files[0].name,'receipt');
  assert.deepEqual(readReceipt(binding,text(op.files[0].value),'install'),[check]);
  await op.run('activate',binding,approval);
  assert.equal(op.files.length,1);
  assert.equal(op.requests.length,0);
  assert.deepEqual(op.calls[2],{action:'activate',args:{site,source:join(import.meta.dirname,'runtime'),persist:true}});
  await op.run('verify',binding,approval);
  assert.equal(op.calls[3].action,'inspect');
  assert.equal(op.calls[3].args.active,true);
  assert.equal(op.requests.length,1);
  assert.equal(op.files.length,2);
  assert.equal(op.files[1].name,'active');
  const list=readReceipt(binding,text(op.files[1].value),'active',approval);
  assert.equal(list.length,2);
  assert.ok(list.every(c=>c.passed===true));
  assert.match(list[1].title,/HTTPS/);
});

test('未批准、批准过期或绑定不符时，启动和验收不调用系统适配器',async t=>{
  const {binding,approval}=fixture(),op=operator(t);
  const expired=fixture(Date.now()-day-1);
  for(const action of ['activate','verify']){
    await assert.rejects(op.run(action,binding));
    await assert.rejects(op.run(action,binding,{...approval,signature:'invalid'}));
    await assert.rejects(op.run(action,newBinding(other).binding,approval));
    await assert.rejects(op.run(action,expired.binding,expired.approval));
  }
  await assert.rejects(op.run('install',{...binding,publicKey:''}));
  assert.equal(op.calls.length+op.files.length+op.requests.length,0);
});

test('系统适配器的空结果、失败和非布尔成功标记均不能生成回执',async t=>{
  const {binding,approval}=fixture();
  for(const bad of [null,{ok:true,checks:[]},{...ok,ok:false},{...ok,ok:'true'},
    {ok:true,checks:[check,{...check,passed:false}]}]){
    const op=operator(t,{inspect:bad});
    await assert.rejects(op.run('install',binding));
    await assert.rejects(op.run('verify',binding,approval));
    assert.equal(op.files.length+op.requests.length,0);
  }
  const failed=operator(t,{install:{...ok,ok:false},activate:{...ok,ok:1},rollback:{ok:'true'}});
  await assert.rejects(failed.run('install',binding));
  await assert.rejects(failed.run('activate',binding,approval));
  await assert.rejects(failed.run('rollback',binding));
  assert.deepEqual(failed.calls.map(c=>c.action),['install','activate','rollback']);
  assert.equal(failed.files.length,0);
});

test('HTTPS 固定连接本机，只发送无凭据的访客读取，站点域名用于证书及主机校验',async()=>{
  const {send,requests}=transport();
  assert.equal((await verifyIngress(site,send)).passed,true);
  assert.equal(requests.length,1);
  const [target]=requests;
  assert.equal(target.host,'127.0.0.1');
  assert.equal(target.port,443);
  assert.equal(target.method,'GET');
  assert.equal(target.path,'/api/revive/session');
  assert.equal(target.servername,new URL(site.origin).hostname);
  assert.deepEqual(target.headers,{Host:target.servername,Accept:'application/json'});
  assert.equal(target.rejectUnauthorized,true);
  assert.equal(target.agent,false);
  assert.ok(target.signal instanceof AbortSignal);
});

test('HTTP 正常仍需证书、站点、防护标记、禁止缓存和严格访客会话，异常不出具生效回执',async t=>{
  const {binding,approval}=fixture();
  const invalid=[
    {error:true},{authorized:false},{status:302},{status:503},
    {headers:{'x-revive-site':other.id}},{headers:{'x-revive-defense':undefined}},
    {headers:{'cache-control':'x-no-store'}},{headers:{'content-type':'application/json-patch+json'}},
    {headers:{'set-cookie':['test=invalid']}},{body:'{'},{body:' '.repeat(8192)+text(guest)},
    ...[{setup:true},{online:false},{user:{role:'owner'}},{ai:true},{unexpected:true}]
      .map(changes=>({body:text({...guest,...changes})}))
  ];
  for(const response of invalid){
    const op=operator(t,{},response);
    await assert.rejects(op.run('verify',binding,approval));
    assert.equal(op.requests.length,1);
    assert.equal(op.files.length,0);
  }
});
