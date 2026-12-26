// A second, fictional store. Its stock and sales records have their own field
// names. No workspace import, merchant DB, credentials or real transactions.
import {siteProfile} from './profile.mjs';

export const site=siteProfile({id:'paper-crane',origin:'https://paper-crane.example.test'});
const accounts=[
  {no:81,alias:'小竹',manager:false},
  {no:82,alias:'阿榆',manager:false},
  {no:90,alias:'纸鹤店主',manager:true}
];
const inventory=[
  {sku:301,title:'方格笔记本',priceFen:2500,left:13,listed:true,revision:2},
  {sku:302,title:'蓝色钢笔',priceFen:3800,left:2,listed:true,revision:1},
  {sku:303,title:'停产铅笔',priceFen:500,left:0,listed:false,revision:1}
];
const sales=[
  {receipt:701,buyer:81,sku:301,title:'方格笔记本',paidFen:2100,time:1767225600000},
  {receipt:702,buyer:82,sku:302,title:'蓝色钢笔',paidFen:3800,time:1767229200000}
];
const stars=[{buyer:81,sku:302},{buyer:82,sku:301}];

// accountNo comes from the store's server-side session, never a browser claim.
export function viewsFor(accountNo){
  const actor=accounts.find(row=>row.no===accountNo);
  if(accountNo!==null&&!actor)throw Error('未知测试账号');
  const owner=actor?.manager===true;
  const user=actor?{id:actor.no,name:actor.alias,role:owner?'owner':'member'}:null;
  const session={user,online:true,setup:false,ai:false};
  const products=inventory.filter(p=>p.listed||owner).map(p=>({
    id:p.sku,name:p.title,cents:p.priceFen,stock:p.left,active:p.listed,version:p.revision
  }));
  const orders=sales.filter(s=>owner||s.buyer===actor?.no).map(s=>({
    id:s.receipt,product:s.sku,name:s.title,cents:s.paidFen,uid:s.buyer,at:s.time,
    status:'placed',reason:'',customer:accounts.find(a=>a.no===s.buyer).alias
  }));
  const favorites=stars.filter(s=>s.buyer===actor?.no).map(s=>s.sku);
  const customers=owner?accounts.filter(a=>!a.manager).map(a=>({id:a.no,name:a.alias})):[];
  return {session,shop:{products,orders,favorites,customers}};
}

export function example(){
  return {
    site:{...site},
    routes:{session:'GET /api/revive/session',shop:'GET /api/revive/shop'},
    samples:{guest:viewsFor(null),member:viewsFor(81),owner:viewsFor(90)}
  };
}
