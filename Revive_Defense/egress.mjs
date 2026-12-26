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
const orderStates=new Set(['placed','requested','returned','declined']);
const validPrice=r=>id(r.cents)&&r.cents<=100000000&&text(r.name,80);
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
  return data.products.every(p=>exact(p,productKeys)&&id(p.id)&&validPrice(p)&&id(p.version)&&
      Number.isSafeInteger(p.stock)&&p.stock>=0&&typeof p.active==='boolean'&&(owner||p.active)) &&
    data.orders.every(o=>(exact(o,orderKeys)||
      (owner&&exact(o,checkedOrderKeys)&&o.status!=='placed'&&validCheck(o.check)))&&
      id(o.id)&&id(o.uid)&&id(o.product)&&id(o.at)&&
      validPrice(o)&&orderStates.has(o.status)&&typeof o.reason==='string'&&o.reason.length<=500&&
      account(o.customer)&&(owner||(o.uid===user.id&&o.customer===user.name))) &&
    data.customers.every(c=>exact(c,['id','name'])&&id(c.id)&&account(c.name)) &&
    data.favorites.every(id);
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
