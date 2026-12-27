import test from 'node:test';
import assert from 'node:assert/strict';
import {Server} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {observe} from './index.mjs';

const profile={id:'rv-0123456789ab',origin:'https://paper.example.test'};
const ids=['orders','price','stock','management','favorites'];

function checkShape(result){
  assert.deepEqual(Object.keys(result).sort(),['checks','ok','rules']);
  assert.deepEqual(result.rules.map(rule=>rule.id),ids);
  assert.equal(result.ok,result.rules.every(rule=>rule.passed));
  assert.ok(Number.isSafeInteger(result.checks)&&result.checks>=0);
  for(const rule of result.rules){
    assert.deepEqual(Object.keys(rule).sort(),['detail','id','passed','scope','title']);
    assert.equal(rule.scope,rule.id==='orders'?'代理交付检查':'店铺业务规则');
    assert.equal(typeof rule.passed,'boolean');
    for(const value of [rule.title,rule.detail,rule.scope]){
      assert.match(value,/^[\p{Script=Han}，。]+$/u);
      assert.ok(value.length<=48);
    }
  }
  assert.doesNotMatch(JSON.stringify(result),/小竹|阿榆|纸鹤|笔记本|钢笔|私有诊断|example\.test|rv-|__Host|sqlite/i);
}

test('两名顾客和店主通过代理联调及四组内存交易，结果只含规则结论',async t=>{
  const listeners=[];
  const listen=Server.prototype.listen;
  t.mock.method(Server.prototype,'listen',function(port,host,...args){
    if(port!==0||host!=='127.0.0.1')throw Error('仅允许本机临时端口');
    listeners.push(this);
    return listen.call(this,port,host,...args);
  });
  const result=await observe(profile);
  checkShape(result);
  assert.equal(result.ok,true);
  assert.equal(result.checks,21);
  assert.equal(listeners.length,2);
  assert.ok(listeners.every(s=>!s.listening));
});

test('不接受上游、交易正文或额外输入，非法标识不启动观察',async t=>{
  const listen=t.mock.method(Server.prototype,'listen',()=>{throw Error('不应启动')});
  let accessed=false;
  for(const input of [null,{},[],{...profile,id:'../other'}, {...profile,origin:profile.origin+'/shop'},
    {...profile,origin:'http://127.0.0.1'}, {...profile,port:1234}, {...profile,upstream:'https://other.example.test'},
    {...profile,orders:[]}, {...profile,origin:'https://192.0.2.20',fixedIPv4:'192.0.2.20'},
    {id:profile.id,get origin(){accessed=true;return profile.origin}}]){
    const result=await observe(input);
    checkShape(result);
    assert.equal(result.ok,false);
    assert.equal(result.checks,0);
    assert.ok(result.rules.every(rule=>!rule.passed));
  }
  assert.equal(accessed,false);
  assert.equal(listen.mock.callCount(),0);
});

test('本机代理无法启动时，订单交付未通过，独立业务检查仍完成',async t=>{
  t.mock.method(Server.prototype,'listen',()=>{throw Error('私有诊断')});
  const result=await observe(profile);
  checkShape(result);
  assert.equal(result.ok,false);
  assert.deepEqual(result.rules.map(rule=>rule.passed),[false,true,true,true,true]);
});

test('内存商城初始化失败时不把代理检查当作业务保证，出错后仍关闭临时库',async t=>{
  const exec=DatabaseSync.prototype.exec,stores=[];
  t.mock.method(DatabaseSync.prototype,'exec',function(sql,...args){
    if(sql.includes('CREATE TABLE users(')){
      stores.push(this);
      throw Error('私有诊断');
    }
    return exec.call(this,sql,...args);
  });
  const result=await observe(profile);
  checkShape(result);
  assert.equal(result.ok,false);
  assert.deepEqual(result.rules.map(rule=>rule.passed),[true,false,false,false,false]);
  assert.equal(stores.length,4);
  assert.ok(stores.every(db=>!db.isOpen));
});

test('同时观察两家店各自使用临时数据，结果互不引用',async()=>{
  const other={id:'rv-9876543210ab',origin:'https://book.example.test'};
  const [a,b]=await Promise.all([observe(profile),observe(other)]);
  assert.ok(a.ok&&b.ok);
  assert.deepEqual(a,b);
  assert.notEqual(a.rules,b.rules);
  assert.ok(a.rules.every((rule,i)=>rule!==b.rules[i]));
});
