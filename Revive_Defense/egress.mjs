// Validate the bytes that would leave the shop endpoint, independently of SQL.
// The caller supplies the session from auth.current(req), never a browser claim.
const exact=(obj,keys)=>obj!==null && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
const id=n=>Number.isSafeInteger(n)&&n>0;
const text=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n;
// Account names use Unicode code points in live/auth.mjs.
const account=s=>typeof s==='string'&&/^[\p{L}\p{N}_.-]{2,32}$/u.test(s);
const productKeys=['id','name','cents','stock','active','version'];
const orderKeys=['id','product','name','cents','uid','at','status','reason','customer'];
const checkedOrderKeys=[...orderKeys,'check'];
const trackedOrderKeys=[...orderKeys,'operationId'];
export const validOperationId=value=>typeof value==='string'&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const orderStates=new Set(['placed','requested','returned','declined']);
const shopText=(s,n)=>text(s,n)&&s.trim().length>0&&!s.includes('\0');
const validPrice=r=>id(r.cents)&&r.cents<=100000000&&shopText(r.name,80);
const validCheck=c=>exact(c,['at','level','findings'])&&id(c.at)&&
  ['pass','review','block'].includes(c.level)&&Array.isArray(c.findings)&&
  c.findings.length<=32&&c.findings.every(f=>text(f,500));

export function validShop(data,user) {
  const keys=['products','orders','favorites','customers'];
  if(!exact(data,keys)||!keys.every(k=>Array.isArray(data[k])))return false;
  if(user!=null && (!id(user.id)||!['member','owner'].includes(user.role)))return false;
  const owner=user?.role==='owner';
  if(!owner && data.customers.length)return false;
  if((user==null && data.orders.length)||((user==null||owner)&&data.favorites.length))return false;
  // Listings can disappear or change after a purchase. Never compare a
  // historical price, name or saved product against today's visible catalog.
  const products=new Set(),favorites=new Set(),orders=new Set();
  for(const p of data.products){
    if(!exact(p,productKeys)||!id(p.id)||products.has(p.id)||!validPrice(p)||!id(p.version)||
       !Number.isSafeInteger(p.stock)||p.stock<0||typeof p.active!=='boolean'||(!owner&&!p.active))return false;
    products.add(p.id);
  }
  for(const product of data.favorites){
    if(!id(product)||favorites.has(product))return false;
    favorites.add(product);
  }
  // Check only identities present in this response. An owner may see a
  // partial roster, and a member may see only their own orders.
  const names=new Map(),usedNames=new Set();
  function customer(uid,name){
    if(!id(uid)||!account(name))return false;
    if(!owner)return user!=null&&uid===user.id&&name===user.name;
    if(uid===user.id||name===user.name)return false;
    if(names.has(uid))return names.get(uid)===name;
    if(usedNames.has(name))return false;
    names.set(uid,name);
    usedNames.add(name);
    return true;
  }
  for(const c of data.customers){
    if(!exact(c,['id','name'])||names.has(c.id)||!customer(c.id,c.name))return false;
  }
  const operations=new Set();
  for(const o of data.orders){
    if(o&&Object.hasOwn(o,'operationId')){
      if(user?.role!=='member'||!exact(o,trackedOrderKeys)||!validOperationId(o.operationId)||operations.has(o.operationId))return false;
      operations.add(o.operationId);
    }else if(!exact(o,orderKeys)&&!(owner&&exact(o,checkedOrderKeys)&&o.status!=='placed'&&validCheck(o.check)))return false;
    if(!id(o.id)||orders.has(o.id)||!id(o.product)||!id(o.at)||!validPrice(o)||!orderStates.has(o.status)||
       !customer(o.uid,o.customer)||(o.status==='placed'?o.reason!=='':!shopText(o.reason,500)))return false;
    orders.add(o.id);
  }
  return true;
}

// live/server.mjs sends shop JSON in one writeHead/end pair. Do not forward
// headers, bytes or errors before validation. Other response shapes fail closed.
export async function inspectShop(handler,req,current){
  let status,body,ended=false;
  const reply={
    get headersSent(){return status!==undefined},
    writeHead(code,headers){
      if(status!==undefined||ended||!Number.isInteger(code))throw Error('Unsupported response');
      if(!/^application\/json(?:;|$)/i.test(headers?.['Content-Type']))throw Error('Expected JSON');
      status=code;
      return reply;
    },
    end(chunk){
      if(ended||!status||typeof chunk!=='string'||Buffer.byteLength(chunk)>4*1024*1024)
        throw Error('Unsupported shop payload');
      body=chunk;ended=true;
    }
  };
  await handler(req,reply);
  if(!ended)throw Error('Incomplete shop response');
  if(status>=400 && status<=599)return {status};
  if(status!==200)throw Error('Unexpected shop status');
  const data=JSON.parse(body);
  if(!validShop(data,await current(req)))throw Error('Shop contract mismatch');
  return {status,body:JSON.stringify(data)};
}
