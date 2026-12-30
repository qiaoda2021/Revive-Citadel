import {siteProfile} from '../../profile.mjs';
import paper from './samples/paper.json' with {type:'json'};
import books from './samples/books.json' with {type:'json'};

export const samples=[paper,books];
// Only errors with these fixed, local messages may be displayed by the API.
export class BlueprintError extends Error {}

const fields={
  orders:['id','uid','product','cents'],
  products:['id','cents','stock'],
  favorites:['uid','product'],
  returns:['order','status']
};
const requireValid=(ok,message='请按样本格式填写业务结构，不要包含交易记录或额外字段。')=>{
  if(!ok)throw new BlueprintError(message);
};

// Only plain JSON records with the indicated keys. Never evaluate expressions,
// read a path from a manifest, or use its origin as a network destination.
function record(value,required,optional=[]){
  requireValid(value&&typeof value==='object'&&!Array.isArray(value)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(value)));
  requireValid(required.every(k=>Object.hasOwn(value,k)));
  for(const k of Reflect.ownKeys(value)){
    const d=Object.getOwnPropertyDescriptor(value,k);
    requireValid((required.includes(k)||optional.includes(k))&&d.enumerable&&Object.hasOwn(d,'value'));
  }
}
function list(value,limit){
  requireValid(Array.isArray(value)&&Object.getPrototypeOf(value)===Array.prototype&&
    value.length<=limit&&Reflect.ownKeys(value).length===value.length+1);
  for(let i=0;i<value.length;i++){
    const d=Object.getOwnPropertyDescriptor(value,i);
    requireValid(d?.enumerable&&Object.hasOwn(d,'value'));
  }
}

function normalize(source){
  record(source,['site','entities','settings']);
  record(source.site,['id','origin']);
  let site;
  try{site=siteProfile(source.site)}
  catch{throw new BlueprintError('请填写有效的站点编号和规范的 HTTPS 域名。')}
  record(source.entities,['orders','products'],['favorites','returns']);
  const entities={};
  for(const [table,allowed] of Object.entries(fields)){
    if(!Object.hasOwn(source.entities,table))continue;
    const names=source.entities[table];
    list(names,allowed.length);
    // Missing business columns must surface as failed checks, not as a
    // silently removed invariant. Reject unknown or duplicate declarations.
    const present=allowed.filter(k=>names.includes(k));
    requireValid(names.length&&present.length===names.length,
      '请核对 '+table+' 的字段名称，不能为空或重复。');
    entities[table]=present;
  }
  record(source.settings,[],['maxPriceDrop']);
  const settings={};
  if(Object.hasOwn(source.settings,'maxPriceDrop')){
    const n=source.settings.maxPriceDrop;
    requireValid(Number.isInteger(n)&&n>=1&&n<=99,'单次降价上限应为 1 至 99 的整数百分比。');
    settings.maxPriceDrop=n;
  }
  return {site:{...site},entities,settings};
}

export function derive(input,edits=[]){
  const source=normalize(input);
  const {entities,settings}=source;
  const rules=[];
  function add(id,title,detail,required=true){
    rules.push({id,title,detail,enabled:true,required,note:''});
  }
  add('orders','订单归属','顾客只能读取自己的订单，访客不能查看。');
  add('price','成交价快照','商品调价后，既有订单仍保留原成交价。');
  if(entities.products.includes('stock'))add('stock','库存下限','正常下单扣减库存，售罄后不能继续扣减。');
  if(entities.favorites)add('favorites','收藏隔离','同一商品的收藏与取消互不影响其他顾客。');
  if(entities.returns)add('returns','退货去重','同一笔订单只能完成一次退货。');
  if(settings.maxPriceDrop!==undefined)
    add('priceGuard','降价保护','单次降价不能超过 '+settings.maxPriceDrop+'%。',false);

  list(edits,rules.length);
  const seen=new Set();
  for(const edit of edits){
    record(edit,['id'],['enabled','note']);
    const rule=rules.find(r=>r.id===edit.id);
    requireValid(rule&&!seen.has(edit.id),'请核对规则编号，不能重复或添加未生成的规则。');
    seen.add(edit.id);
    if(Object.hasOwn(edit,'enabled')){
      requireValid(typeof edit.enabled==='boolean'&&(edit.enabled||!rule.required),'必需规则不能关闭。');
      rule.enabled=edit.enabled;
    }
    if(Object.hasOwn(edit,'note')){
      const s=edit.note;
      requireValid(typeof s==='string'&&s.length<=120&&!/[<>\p{C}\p{Zl}\p{Zp}]/u.test(s),
        '备注限 120 字以内的单行纯文本，不使用尖括号或控制字符。');
      rule.note=s.trim();
    }
  }
  return {source,rules};
}

const allowedPrice=(original,cents,limit)=>Number.isSafeInteger(original)&&cents*100>=original*(100-limit);

// Use the same integer comparison as the local rehearsal. An absent or
// disabled rule cannot predict a pass or denial, even if it has a saved limit.
export function priceImpact(previous,next){
  const limit=plan=>plan?.rules.some(r=>r.id==='priceGuard'&&r.enabled)?plan.source.settings.maxPriceDrop:null;
  const before=limit(previous),after=limit(next);
  if(before===after)return null;
  const original=10000;
  const edges=[before,after].filter(n=>n!==null).map(n=>original*(100-n)/100);
  const prices=edges.flatMap(edge=>[edge,edge-1]).sort((a,b)=>b-a);
  const check=(cents,n)=>n===null?null:allowedPrice(original,cents,n);
  return {before,after,original,rows:prices.map(cents=>({
    cents,before:check(cents,before),after:check(cents,after)
  }))};
}

// Each scenario projects synthetic rows onto only the declared columns.
// This tests the local reference model, never a live merchant implementation.
function scenarios({entities,settings}){
  const project=(table,data)=>Object.fromEntries(entities[table].map(k=>[k,data[k]]));
  const product=()=>project('products',{id:7,cents:10000,stock:1});
  const place=(id,uid,p)=>project('orders',{id,uid,product:p.id,cents:p.cents});
  return {
    orders(check){
      const orders=[place(1,91,product()),place(2,92,product())];
      const visible=uid=>orders.filter(o=>o.uid===uid).map(o=>o.id);
      check(visible(91).length===1&&visible(91)[0]===1);
      check(visible(92).length===1&&visible(92)[0]===2);
      check(visible(null).length===0);
      return ['订单按顾客分开，访客不可见。','请核对 orders.id 和 orders.uid，无法区分两名顾客的订单。'];
    },
    price(check){
      const p=product(),before=place(1,91,p);
      if(Object.hasOwn(p,'cents'))p.cents=12000;
      const after=place(2,92,p);
      check(before.product===7&&after.product===7);
      check(before.cents===10000&&after.cents===12000);
      return ['调价前后两笔订单各自保留成交价。','请核对 products 的 id、cents 和 orders 的 product、cents。'];
    },
    stock(check){
      const p=product();
      const buy=id=>{
        if(p.id!==id||!(p.stock>0))return false;
        p.stock--;
        return true;
      };
      check(buy(7)&&p.stock===0);
      check(!buy(7)&&p.stock===0);
      return ['库存扣至零，下一单未扣减。','请核对 products.id、products.stock 和库存扣减规则。'];
    },
    favorites(check){
      const saved=[91,92].map(uid=>project('favorites',{uid,product:7}));
      const has=(rows,id)=>rows.some(f=>f.uid===id&&f.product===7);
      check(has(saved,91)&&has(saved,92));
      const remaining=saved.filter(f=>f.uid!==91||f.product!==7);
      check(!has(remaining,91)&&has(remaining,92));
      return ['取消收藏未改变另一名顾客的列表。','请核对 favorites.uid 和 favorites.product。'];
    },
    returns(check){
      const sale=place(1,91,product());
      const request=project('returns',{order:sale.id,status:'requested'});
      const accept=id=>{
        if(request.order!==id||request.status!=='requested')return false;
        request.status='returned';
        return true;
      };
      check(!accept(2));
      check(accept(1));
      check(!accept(1));
      return ['对应订单处理一次，重复处理被拒绝。','请核对 orders.id、returns.order 和 returns.status。'];
    },
    priceGuard(check){
      const p=product(),limit=settings.maxPriceDrop;
      const allowed=next=>allowedPrice(p.cents,next,limit);
      const boundary=10000-limit*100;
      check(allowed(boundary));
      check(!allowed(boundary-1));
      check(allowed(12000));
      return ['允许降价 '+limit+'%，多降一分会被拒绝。','请核对 products.cents 和降价上限。'];
    }
  };
}

export function rehearse(input,rules){
  // Rebuild every condition and label from the manifest. Reject stale,
  // missing or substituted rules rather than interpreting a saved payload.
  list(rules,6);
  const keys=['id','title','detail','enabled','required','note'];
  const edits=rules.map(rule=>{
    record(rule,keys);
    return {id:rule.id,enabled:rule.enabled,note:rule.note};
  });
  const plan=derive(input,edits);
  requireValid(plan.rules.length===rules.length&&
    plan.rules.every((rule,i)=>keys.every(key=>rule[key]===rules[i][key])),
    '业务结构和规则不一致，请重新生成并确认。');
  const run=scenarios(plan.source);
  let checks=0;
  const results=plan.rules.filter(rule=>rule.enabled).map(({id})=>{
    let passed=true;
    const [success,failure]=run[id](condition=>{
      checks++;
      if(condition!==true)passed=false;
    });
    return {id,passed,detail:passed?success:failure};
  });
  return {ok:results.length>0&&results.every(r=>r.passed),checks,results};
}
