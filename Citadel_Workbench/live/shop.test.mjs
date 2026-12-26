import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {accounts} from './auth.mjs';
import {shop} from './shop.mjs';

const owner={id:1,role:'owner'}, alice={id:2,role:'member'}, bob={id:3,role:'member'};
const policy={orderLimit:true,returnGuard:true,priceGuard:true};
const example={name:'布包',stock:5,cents:8800,active:true};
function fixture(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  accounts(db);
  for(const user of [owner,alice,bob])
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(user.id,'u'+user.id,user.role,'salt',Buffer.from('hash'));
  const service=shop(db);
  function write(user,act,input,p=policy) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result=service.write(user,act,input,p);
      db.exec('COMMIT');
      return result;
    } catch(e) {db.exec('ROLLBACK');throw e}
  }
  const item=()=>service.read(owner).products[0];
  return {...service,write,item,db};
}

test('空库、访客和角色权限，产品参数验证及上下架',t=>{
  const {read,write,item}=fixture(t);
  assert.deepEqual(read(null),{products:[],orders:[],customers:[],favorites:[]});
  assert.deepEqual(read(owner).customers.map(x=>x.id),[3,2]);
  assert.throws(()=>write(null,'product',example),{status:401});
  assert.throws(()=>write(alice,'product',example),{status:403});
  for(const bad of [{name:''},{stock:-1},{active:1},{cents:1.1},{id:'1'},{cents:0}])
    assert.throws(()=>write(owner,'product',{...example,...bad}),{status:400});
  write(owner,'product',example);
  assert.deepEqual(read(null).products,[{...example,id:1,version:1}]);
  assert.throws(()=>write(owner,'order',item()),{status:403});
  assert.throws(()=>write(owner,'product',{...item(),cents:4399}),{status:409});
  write(owner,'product',{...item(),active:false});
  assert.deepEqual(read(alice).products,[]);
  assert.throws(()=>write(alice,'order',item()),{status:404});
  assert.throws(()=>write(alice,'favorite',{id:1,saved:true}),{status:404});
});

test('库存版本和快照，订单与收藏按顾客隔离，退货只恢复一次库存',t=>{
  const {read,write,item}=fixture(t);
  write(owner,'product',{...example,stock:1});
  const first=item();
  write(alice,'favorite',{id:1,saved:true});
  write(alice,'favorite',{id:1,saved:true});
  write(bob,'favorite',{id:1,saved:false});
  assert.deepEqual(read(alice).favorites,[1]);
  assert.deepEqual(read(bob).favorites,[]);
  write(alice,'order',{...first,cents:1,uid:bob.id});
  assert.equal(item().stock,0);
  assert.throws(()=>write(bob,'order',item()),{status:409});
  assert.throws(()=>write(owner,'product',first),{status:409});
  write(owner,'product',{...item(),name:'新布包',cents:4400});
  const order=read(alice).orders[0];
  assert.equal(order.name,'布包');
  assert.equal(order.cents,8800);
  assert.equal(order.customer,'u2');
  assert.deepEqual(read(bob).orders,[]);
  assert.deepEqual(read(bob).customers,[]);
  assert.deepEqual(read(owner).orders,[order]);
  assert.throws(()=>write(bob,'return',{id:1,reason:'不合适'}),{status:409});
  for(const reason of ['138-0000-0000','example@example.org','１３８ ００００ ００００'])
    assert.throws(()=>write(alice,'return',{id:1,reason}),{status:422});
  write(alice,'return',{id:1,reason:'不合适'});
  assert.equal(read(owner).orders[0].status,'requested');
  assert.throws(()=>write(alice,'decision',{id:1,accept:true}),{status:403});
  assert.throws(()=>write(owner,'decision',{id:1,accept:'false'}),{status:400});
  write(owner,'decision',{id:1,accept:true});
  assert.throws(()=>write(owner,'decision',{id:1,accept:true}),{status:409});
  assert.equal(read(alice).orders[0].status,'returned');
  assert.equal(item().stock,1);
  assert.throws(()=>write(bob,'order',first),{status:409});
  write(bob,'order',item());
  write(bob,'return',{id:2,reason:'不合适'});
  write(owner,'decision',{id:2,accept:false});
  assert.equal(read(bob).orders[0].status,'declined');
  assert.equal(item().stock,0);
});

test('限单按账号和滑动时间窗口计算；多表操作失败时外层事务完整回滚',t=>{
  const {write,item,db}=fixture(t);
  write(owner,'product',example);
  for(let i=0;i<3;i++) write(alice,'order',item());
  assert.throws(()=>write(alice,'order',item()),{status:429});
  write(bob,'order',item());
  assert.equal(item().stock,1);
  db.prepare('UPDATE orders SET at=? WHERE id=1').run(Date.now()-60000);
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT,'stopped'); END;");
  assert.throws(()=>write(alice,'order',item()),/stopped/);
  assert.equal(item().stock,1);
  db.exec('DROP TRIGGER fail');
  write(alice,'order',item());
  assert.equal(item().stock,0);
});

test('验证八种策略组合，副本不写入主库且能识别关联异常',t=>{
  const {read,write,item,verify,snapshotChecks,db}=fixture(t);
  write(owner,'product',example);
  write(alice,'favorite',{id:1,saved:true});
  write(alice,'order',item());
  write(alice,'return',{id:1,reason:'仅供店主查阅'});
  const original=read(owner);
  for(const priceGuard of [true,false]) for(const orderLimit of [true,false]) for(const returnGuard of [true,false]) {
    const checks=verify({priceGuard,orderLimit,returnGuard});
    assert.equal(checks.length,6);
    assert.ok(checks.every(c=>c.ok));
  }
  const checks=snapshotChecks(policy);
  assert.equal(checks[0].ok,true);
  assert.match(checks[0].detail,/1 件商品、1 笔订单、1 条收藏/);
  assert.doesNotMatch(JSON.stringify(checks),/仅供店主查阅|u2/);
  assert.deepEqual(read(owner),original);
  db.exec('UPDATE orders SET uid=1');
  assert.equal(snapshotChecks(policy)[0].ok,false);
  db.exec('PRAGMA foreign_keys=OFF;UPDATE orders SET uid=99');
  assert.equal(snapshotChecks(policy)[0].ok,false);
});
