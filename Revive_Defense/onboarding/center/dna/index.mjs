import {DatabaseSync} from 'node:sqlite';
import {shop} from '../../../../Citadel_Workbench/live/shop.mjs';
import {validShop} from '../../../egress.mjs';
import {checkContract} from '../../compatibility.mjs';
import {siteProfile} from '../../profile.mjs';
import {example,viewsFor} from '../../stationery.mjs';
import {trial} from '../../trial.mjs';

// The submitted identity is only compared with the profile contract. trial()
// creates its own paired loopback servers with the built-in fictional store.
async function delivery(site,check){
  const contract=example();
  contract.site=site;
  const a=contract.samples.member,b=viewsFor(82);
  check(checkContract(contract).status==='compatible');
  check(checkContract({...contract,samples:{...contract.samples,member:b}}).status==='compatible');
  check(a.shop.orders.length>0&&b.shop.orders.length>0&&
    !validShop(a.shop,b.session.user)&&!validShop(b.shop,a.session.user));
  const result=await trial();
  check(result.status==='compatible'&&result.checks.length>0&&result.checks.every(c=>c.status==='pass'));
}

// Each scenario owns its in-memory tables and commits the same shop writes
// as live/server.mjs. No workspace, file-backed DB, rules engine or AI service.
function inStore(run,check){
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL)');
    const a=viewsFor(81),b=viewsFor(82),merchant=viewsFor(90);
    const [first,second,owner]=[a,b,merchant].map(view=>view.session.user);
    const insert=db.prepare('INSERT INTO users VALUES(?,?,?)');
    for(const actor of [first,second,owner])insert.run(actor.id,actor.name,actor.role);
    const {read,write}=shop(db);
    const defaults=Object.freeze({});
    function submit(actor,action,input){
      db.exec('BEGIN IMMEDIATE');
      try{
        write(actor,action,input,defaults);
        db.exec('COMMIT');
      }catch(error){
        db.exec('ROLLBACK');
        throw error;
      }
    }
    function denied(status,actor,action,input){
      try{submit(actor,action,input)}
      catch(error){return error.status===status}
      return false;
    }
    const sale=a.shop.orders[0];
    const listing=merchant.shop.products.find(p=>p.id===sale.product);
    const item=()=>read(owner).products[0];
    submit(owner,'product',{name:listing.name,cents:sale.cents,stock:2,active:true});
    run({first,second,owner,read,submit,denied,item,listing,check});
  }finally{db.close()}
}

function price({first,second,owner,read,submit,item,listing,check}){
  const before=item();
  submit(first,'order',before);
  const [original]=read(first).orders;
  check(original.cents===before.cents&&before.cents!==listing.cents);
  submit(owner,'product',{...item(),cents:listing.cents});
  submit(second,'order',item());
  const [older]=read(first).orders,[newer]=read(second).orders;
  check(older.id===original.id&&older.cents===before.cents&&older.uid===first.id);
  check(newer.id!==older.id&&newer.cents===listing.cents&&newer.uid===second.id);
}

function stock({first,second,owner,read,submit,denied,item,check}){
  submit(first,'order',item());
  check(item().stock===1);
  submit(second,'order',item());
  const sold=item();
  check(sold.stock===0);
  // Use the latest version so rejection cannot be explained by stale data.
  check(denied(409,first,'order',sold));
  check(denied(400,owner,'product',{...sold,stock:-1}));
  check(item().stock===0&&item().version===sold.version&&read(owner).orders.length===2);
}

function management({first,second,owner,read,submit,denied,item,check}){
  const change={...item(),stock:3};
  check(denied(401,null,'product',change)&&denied(403,first,'product',change));
  check(item().stock===2&&read(first).customers.length===0&&read(owner).customers.length===2);
  submit(owner,'product',change);
  check(item().stock===3);
  submit(first,'order',item());
  const {id}=read(first).orders[0];
  submit(first,'return',{id,reason:'申请退货'});
  check(denied(403,second,'decision',{id,accept:true})&&read(first).orders[0].status==='requested');
  submit(owner,'decision',{id,accept:true});
  check(read(first).orders[0].status==='returned'&&item().stock===3);
}

function favorites({first,second,read,submit,item,check}){
  const {id}=item();
  const save=(actor,saved)=>submit(actor,'favorite',{id,saved});
  const has=actor=>read(actor).favorites.includes(id);
  save(first,true);
  check(has(first)&&!has(second));
  save(second,true);
  check(has(first)&&has(second));
  save(first,false);
  check(!has(first)&&has(second));
  save(second,false);
  check(!has(first)&&!has(second));
}

const scenarios=[
  ['orders','顾客只收到自己的订单','本机代理已拦截混入他人订单的响应。',delivery],
  ['price','调价保留原成交价','旧订单金额不变，新订单按新价成交。',price],
  ['stock','库存不能为负','售罄后无法继续下单，也无法录入负库存。',stock],
  ['management','店主管理权限','顾客无法修改商品或审批退货，店主可以。',management],
  ['favorites','收藏按账号隔离','一位顾客取消收藏，不影响另一位顾客。',favorites]
];

export async function observe(input){
  let site,checks=0;
  try{
    const profile=siteProfile(input);
    if(!Object.hasOwn(profile,'fixedIPv4'))site=profile;
  }catch{ /* Untrusted input and exception text never enter the record. */ }
  function check(condition){
    checks++;
    if(condition!==true)throw Error('隔离观察未通过');
  }
  const rules=[];
  for(const [id,title,detail,run] of scenarios){
    const proxy=run===delivery;
    let passed=false;
    if(site){
      try{
        if(proxy)await delivery(site,check);
        else inStore(run,check);
        passed=true;
      }catch{ /* Keep other independent checks available for diagnosis. */ }
    }
    rules.push({id,title,detail:passed?detail:site?'隔离观察未通过，请复核。':'店铺标识无效，未开始观察。',
      scope:proxy?'代理交付检查':'店铺业务规则',passed});
  }
  return {ok:rules.every(rule=>rule.passed),rules,checks};
}
