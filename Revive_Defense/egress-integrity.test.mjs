import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {shop} from '../Citadel_Workbench/live/shop.mjs';
import {validShop} from './egress.mjs';
import {protect} from './defend.mjs';

const owner={id:1,name:'样本店主',role:'owner'};
const buyer={id:2,name:'纸鹤顾客',role:'member'};
const product={id:8,name:'虚构本子',active:true,cents:2600,stock:3,version:2};
const sale={id:5,product:8,name:'旧款本子',cents:2000,at:10,status:'placed',reason:'',uid:2,customer:buyer.name};
const empty={products:[],customers:[],orders:[],favorites:[]};
const customer={id:buyer.id,name:buyer.name};

test('商城响应的编号在各自列表内唯一，重复购买同一商品仍合法',()=>{
  for(const [user,rows] of [
    [null,{products:[product,{...product,stock:0}]}],
    [buyer,{orders:[sale,{...sale,cents:10}]}],
    [buyer,{favorites:[8,9,8]}],
    [owner,{customers:[customer,{...customer}]}]
  ])assert.equal(validShop({...empty,...rows},user),false);
  const repeat={...empty,products:[product],orders:[sale,{...sale,id:8}],favorites:[8]};
  assert.equal(validShop(repeat,buyer),true);
});

test('操作编号只出现在顾客本人的订单上；新旧订单可混合，编号不得重复',()=>{
  const operationId='9a83b201-675d-48cd-ae1f-1a59c3ae0bc1';
  const tracked={...sale,operationId};
  const next={...tracked,id:6,status:'returned',reason:'换款'};
  const valid=(user,...orders)=>validShop({...empty,orders},user);
  assert.equal(valid(buyer,tracked,{...sale,id:7},{...next,operationId:operationId.replace('-ae1f','-8e1f')}),true);
  assert.equal(valid(buyer,tracked,next),false);
  for(const actor of [null,owner,{...buyer,id:3},{...buyer,name:'其他顾客'}])
    assert.equal(valid(actor,tracked),false);
  assert.equal(valid(buyer,{...tracked,other:1}),false);
  assert.equal(validShop({...empty,products:[{...product,operationId}]},buyer),false);
  for(const value of [null,1,'',[operationId],operationId.toUpperCase(),operationId.slice(1),
    operationId.replace('-48cd','-18cd'),operationId.replace('-ae1f','-fe1f')])
    assert.equal(valid(buyer,{...sale,operationId:value}),false);
});

test('商品、成交快照和退货说明遵循商城写入约束，已下单的订单不携带退货说明',()=>{
  const validOrder=changes=>validShop({...empty,orders:[{...sale,...changes}]},buyer);
  for(const name of ['', ' \t\n\u3000', '本\0子','字'.repeat(81)]){
    assert.equal(validShop({...empty,products:[{...product,name}]},null),false);
    assert.equal(validOrder({name}),false);
  }
  assert.equal(validOrder({reason:'不应发送的说明'}),false);
  for(const status of ['requested','returned','declined']){
    for(const reason of [null,'',' \n\t','文字\0末尾','退'.repeat(501)])
      assert.equal(validOrder({status,reason}),false);
    assert.equal(validOrder({status,reason:'换'.repeat(500),name:'笔'.repeat(80)}),true);
  }
});

test('店主所见名单和订单的账号标识与姓名一一对应，兼容精简名单',()=>{
  const valid=(customers,orders)=>validShop({...empty,customers,orders},owner);
  const other={id:3,name:'另一位顾客'};
  const repeat={...sale,id:6};
  assert.equal(valid([customer,other],[sale,repeat]),true);
  assert.equal(valid([],[sale,repeat]),true);
  assert.equal(valid([customer,{...other,name:buyer.name}],[]),false);
  for(const conflict of [{...customer,name:other.name},{...other,name:buyer.name}]){
    assert.equal(valid([conflict],[sale]),false);
    assert.equal(valid([],[sale,{...repeat,uid:conflict.id,customer:conflict.name}]),false);
  }
  for(const conflict of [{...customer,id:owner.id},{...customer,name:owner.name}]){
    assert.equal(valid([conflict],[]),false);
    assert.equal(valid([],[{...sale,uid:conflict.id,customer:conflict.name}]),false);
  }
});

test('真实内存商城改名、调价、下架或退货后，快照和保留收藏仍能交付',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT UNIQUE,role TEXT)');
  for(const actor of [owner,buyer])db.prepare('INSERT INTO users VALUES(?,?,?)').run(actor.id,actor.name,actor.role);
  const store=shop(db);
  const write=(actor,action,input)=>store.write(actor,action,input,{});
  db.exec('BEGIN IMMEDIATE');
  write(owner,'product',{name:'原版',stock:2,cents:1000,active:true});
  const [first]=store.read(buyer).products;
  write(buyer,'favorite',{id:first.id,saved:true});
  write(buyer,'order',{id:first.id,version:first.version});
  const [current]=store.read(owner).products;
  write(owner,'product',{...current,name:'新版',active:false,cents:1300});
  const view=store.read(buyer);
  assert.deepEqual(view.products,[]);
  assert.deepEqual(view.favorites,[first.id]);
  assert.equal(view.orders[0].name,first.name);
  assert.equal(view.orders[0].cents,first.cents);
  const id=view.orders[0].id;
  for(const status of ['placed','requested','declined']){
    if(status==='requested')write(buyer,'return',{id,reason:'改用新版'});
    if(status==='declined')write(owner,'decision',{id,accept:false});
    assert.equal(store.read(owner).orders[0].status,status);
    for(const actor of [null,buyer,owner])assert.equal(validShop(store.read(actor),actor),true);
  }
  db.exec('COMMIT');
});

test('出站异常在 GET 和 HEAD 都不交付，恢复后可读，事件不含上游字段',async t=>{
  let rows=[sale,sale];
  const server=createServer((_req,res)=>{
    res.writeHead(200,{'Content-Type':'application/json','X-Fixture':'private'});
    res.end(JSON.stringify({...empty,orders:rows}));
  });
  const control=protect({server,auth:{current:()=>buyer}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  const url='http://127.0.0.1:'+server.address().port+'/api/revive/shop?view=overview';
  for(const method of ['GET','HEAD']){
    const res=await fetch(url,{method});
    assert.equal(res.status,502);
    assert.equal(res.headers.has('x-fixture'),false);
    assert.doesNotMatch(await res.text(),/纸鹤|旧款|customer|orders/);
  }
  rows=[sale];
  assert.deepEqual(await (await fetch(url)).json(),{...empty,orders:rows});
  const snapshot=control.snapshot();
  assert.equal(snapshot.totals.blocked,2);
  assert.deepEqual(snapshot.events.map(event=>event.kind),['egress','egress']);
  assert.doesNotMatch(JSON.stringify(snapshot),/纸鹤|旧款|customer|orders/);
});
