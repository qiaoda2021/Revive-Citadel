import {secureSession} from '../standalone/https-origin.mjs';
import {validShop} from '../egress.mjs';
import {siteProfile} from './profile.mjs';

const roles={guest:'访客',member:'顾客',owner:'店主'};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,fields)=>object(v)&&Object.keys(v).length===fields.length&&fields.every(f=>Object.hasOwn(v,f));
const row=(item,ok,pass,fail)=>({item,status:ok?'pass':'fail',detail:ok?pass:fail});

// Reports contain only the fixed diagnostic vocabulary, never submitted
// values, property names, thrown exception messages or sample payloads.
export function report(checks,trial=false){
  const status=checks.some(c=>c.status==='fail')?'incompatible':
    checks.some(c=>c.status==='missing')?'partial':'compatible';
  return {
    scope:trial?'本机合成店铺与代理联调':'离线 JSON 样本检查',
    status,checks,
    boundary:'仅覆盖给出的会话与商城读取合约。未验证真实站点、TLS、交易写入、收藏归属或上线条件。'
  };
}

export function invalidInput(){
  return report([{item:'输入',status:'fail',detail:'请使用 --sample 的结构，移除额外字段，按 UTF-8 JSON 提交，整体不超过 13 MiB。'}]);
}

// Only explain a failed validShop decision. No local diagnostic can grant access.
function shopHint(shop,user){
  const fields=['products','orders','favorites','customers'];
  if(!exact(shop,fields)||!fields.every(k=>Array.isArray(shop[k])))
    return '请仅返回 products、orders、favorites、customers 四个数组。缺少记录时使用空数组。';
  if(user?.role!=='owner'&&shop.customers.length)
    return '顾客名单仅对店主可见。请清空其他角色返回的 customers。';
  if(!user&&shop.orders.length)return '访客响应含有订单。请在无有效会话时清空 orders。';
  if(user?.role==='member'&&shop.orders.some(order=>order?.uid!==user.id||order?.customer!==user.name))
    return '订单与当前顾客不匹配。请按服务端会话筛选订单，并核对 uid 和 customer。';
  if(user?.role!=='owner'&&shop.products.some(product=>product?.active===false))
    return '请从访客和顾客的商品列表中移除已下架商品。';
  if(user?.role!=='member'&&shop.favorites.length)return '仅顾客可收到收藏。请为其他角色返回空数组。';
  return '请按模板核对字段、整数分金额、订单状态及类型，移除额外字段。';
}

function checkRole(role,sample,checks){
  const label=roles[role];
  if(!exact(sample,['session','shop'])){
    checks.push({item:label,status:'fail',detail:'每份样本只能包含 session 和 shop。'});
    return;
  }
  let user;
  try{
    const bytes=Buffer.from(JSON.stringify(sample.session));
    if(bytes.length<=8192)user=secureSession(bytes).user;
  }catch{}
  const matches=role==='guest'?user===null:user?.role===role;
  checks.push(row(label+'会话',matches,'会话结构和角色匹配。',
    '请按样例提供对应角色的服务端会话，保持字段、类型和角色一致，大小不超过 8 KiB。'));
  if(!matches)return;

  let ok=false,withinLimit=false;
  try{
    withinLimit=Buffer.byteLength(JSON.stringify(sample.shop))<=4*1024*1024;
    ok=withinLimit&&validShop(sample.shop,user);
  }catch{}
  checks.push(row(label+'商城',ok,'字段与当前角色可见范围符合规则。',ok?'':
    withinLimit?shopHint(sample.shop,user):'请将商城响应控制在 4 MiB 内。'));
  if(!ok)return;
  if(role==='member'&&!sample.shop.orders.length)
    checks.push({item:'本人订单',status:'missing',detail:'请补一笔属于这名顾客的虚构订单，才能核对归属。'});
  if(role==='guest'&&!sample.shop.products.length)
    checks.push({item:'在售商品',status:'missing',detail:'请补一个在售的虚构商品，才能核对商品字段。'});
}

// The routes are declarations to compare, never destinations to contact.
export function checkContract(input){
  if(!exact(input,['site','routes','samples'])||!exact(input.routes,['session','shop'])||
     !object(input.samples)||Object.keys(input.samples).some(k=>!Object.hasOwn(roles,k)))return invalidInput();
  const checks=[];
  try{siteProfile(input.site)}
  catch{
    return report([{item:'站点',status:'fail',detail:'核对店铺 id 和规范 HTTPS 来源。禁止添加上游、端口、路径、凭据或其他字段。'}]);
  }
  checks.push({item:'站点',status:'pass',detail:'固定站点标识格式有效，未建立站外连接。'});
  for(const [field,label] of [['session','会话'],['shop','商城']]){
    const expected='GET /api/revive/'+field;
    checks.push(row(label+'路由',input.routes[field]===expected,'声明匹配 '+expected+'。','请在店铺适配层提供 '+expected+'。'));
  }
  for(const [role,label] of Object.entries(roles)){
    if(Object.hasOwn(input.samples,role))checkRole(role,input.samples[role],checks);
    else checks.push({item:label+'样本',status:role==='guest'?'fail':'missing',detail:'缺少对应样本，该角色的访问范围未验证。'});
  }
  if(input.samples.member?.session?.user?.id!==undefined&&
     input.samples.member.session.user.id===input.samples.owner?.session?.user?.id)
    checks.push({item:'账号区分',status:'fail',detail:'请分别使用两个不同的虚构店主与顾客账号。'});
  return report(checks);
}
