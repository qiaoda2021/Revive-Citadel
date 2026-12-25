// Signed-in member and admin surfaces. Only the platform supplies identity.
const inventoryPage=/*INVENTORY*/'';
const storePage=/*STORE*/'';
const categoryNames=['服饰','家居','出行','数码'];
const productReady=new WeakSet();
async function seedProducts(db){
 if(productReady.has(db))return;
 const existing=await db.prepare("SELECT count(*) AS n FROM demo_products WHERE length(sku)=5").first();
 if(existing.n===12){productReady.add(db);return}
 const groups=[0,1,2,0,1,0,1,3,2,0,1,2];
 const entries=new Map();
 for(const c of starter)for(const o of c.orders) if(!entries.has(o.product[0])){
  const i=entries.size;entries.set(o.product[0],['RV'+String(i+1).padStart(3,'0'),o.product[0],categoryNames[groups[i]],o.amount*100,[32,24,18,6,40,21,63,12,36,7,26,17][i]]);
 }
 if(entries.size!==12)throw Error('catalog');
 const q=await db.prepare("INSERT OR IGNORE INTO demo_products(sku,title,category,cents,stock,active,updated) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),json_extract(value,'$[4]'),1,? FROM json_each(?)").bind(Date.now(),JSON.stringify([...entries.values()])).run();
 if(!q.success)throw Error('seed');productReady.add(db);
}
async function payload(request,limit){
 try{
  const reader=request.body.getReader(),bytes=new Uint8Array(limit);
  let offset=0;
  while(true){
   const {done,value}=await reader.read();if(done)break;
   if(offset+value.length>limit){reader.cancel().catch(()=>{});return null}
   bytes.set(value,offset);offset+=value.length;
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,offset)));
 }catch{return null}
}
function memberEntry(path){
 return privateReply(entry(false).replaceAll('%2Fadmin',encodeURIComponent(path)).replace('管理员登录','用户登录').replace('请使用指定的 ChatGPT 管理员账号登录，查看安全监控、客户库、订单与商品。','登录后可以浏览在售商品，收藏喜欢的款式。'));
}
async function members(request,url,env,ctx){
 const path=url.pathname,personal=['/user','/api/products','/api/favorites'].includes(path);
 const view=!path.startsWith('/api/'), favorite=path==='/api/favorites',edit=path==='/api/owner/product',customer=path==='/admin/customers';
 const resource=personal?(favorite?'favorite':'store'):customer?'directory':edit?'productEdit':'inventory';
 const {authenticated,owner}=identity(request,env);
 const log=(status,action,reason)=>persist(env,ctx,request,resource,status,action,[reason]);
 async function deny(status,reason){await log(status,status===503?'error':'deny',reason);return json({error:reason},status)}
 if(!authenticated||(!personal&&!owner)){
  if(view&&request.method==='GET'){
   await log(authenticated?403:200,authenticated?'deny':'login',authenticated?'ownerOnly':'signIn');
   return personal?memberEntry(path):privateReply(entry(authenticated).replaceAll('%2Fadmin',encodeURIComponent(path)),authenticated?403:200);
  }
  return deny(authenticated?403:401,authenticated?'ownerOnly':'signIn');
 }
 if(request.method!==((edit||favorite)?'POST':'GET'))return deny(405,'verb');
 if(view){
  await log(200,'allow',personal?'memberView':'ownerView');
  if(customer)return privateReply(withRole(page,'admin').replace('<div id="app">',()=> (/*CUSTOMER_NAV*/'')+'<div id="app">'),200,'text/html; charset=utf-8',{'Content-Security-Policy':policy});
  return privateReply(personal?(owner?storePage.replace('<!--OWNER-->','<a href="/admin">管理后台</a>'):storePage):inventoryPage);
 }
 if(url.search)return deny(400,'badInput');
 const db=env?.DB;
 if(!db)return deny(503,'storeError');
 const member=request.headers.get('oai-authenticated-user-id');
 try{
  await seedProducts(db);
  if(edit||favorite){
   if(request.headers.get('origin')!==url.origin||request.headers.get('x-revive-action')!==(favorite?'favorite':'product')||request.headers.get('content-type')!=='application/json')return deny(403,'origin');
   const data=await payload(request,1024);
   if(!data||typeof data.sku!=='string'||(data.sku!==''&&!/^RV(?:\d{3}|[0-9a-f]{12})$/.test(data.sku)))return deny(400,'badInput');
   const keys=Object.keys(data).sort().join(',');
   if(favorite){
    if(!data.sku||keys!=='saved,sku'||typeof data.saved!=='boolean')return deny(400,'badInput');
    const key=JSON.stringify([member,data.sku]);
    const r=data.saved?await db.prepare("INSERT OR IGNORE INTO demo_favorites(key,member,sku) SELECT ?,?,sku FROM demo_products WHERE sku=? AND active=1").bind(key,member,data.sku).run():
      await db.prepare('DELETE FROM demo_favorites WHERE key=? AND member=?').bind(key,member).run();
    if(!r.success)throw Error('write');
    await log(200,'allow','saved');return json({ok:true});
   }
   const {title,category,cents,stock,active,revision}=data;
   if(keys!=='active,category,cents,revision,sku,stock,title'||typeof title!=='string'||!title.trim()||title.length>36||/[<>\x00-\x1f]/.test(title)||!categoryNames.includes(category)||
    !Number.isSafeInteger(cents)||cents<1||cents>99999999||!Number.isSafeInteger(stock)||stock<0||stock>99999||
    ![0,1].includes(active)||!Number.isSafeInteger(revision)||revision<0||(!data.sku&&revision!==0))return deny(400,'badInput');
   const sku=data.sku||'RV'+crypto.randomUUID().replaceAll('-','').slice(0,12),stamp=crypto.randomUUID(),now=Date.now();
   const args=[title.trim(),category,cents,stock,active,stamp,now,sku];
   const write=data.sku?db.prepare('UPDATE demo_products SET title=?,category=?,cents=?,stock=?,active=?,stamp=?,updated=?,revision=revision+1 WHERE sku=? AND revision=? RETURNING sku').bind(...args,revision):
    db.prepare('INSERT INTO demo_products(title,category,cents,stock,active,stamp,updated,sku) VALUES(?,?,?,?,?,?,?,?) RETURNING sku').bind(...args);
   const result=await db.batch([write,db.prepare("INSERT INTO guard_events(at,method,resource,status,decision,reason,priority,wait) SELECT updated,'POST','productEdit',200,'allow','productChange',0,0 FROM demo_products WHERE sku=? AND stamp=?").bind(sku,stamp)]);
   if(result.some(r=>!r.success))throw Error('save');
   if(!result[0].results.length)return deny(409,'stale');
   return json({ok:true,sku});
  }
  const rows=personal?await db.prepare("SELECT p.sku,p.title,p.category,p.cents,(p.stock>0) AS available,(f.sku IS NOT NULL) AS saved FROM demo_products p LEFT JOIN demo_favorites f ON f.sku=p.sku AND f.member=? WHERE p.active=1 ORDER BY p.sku").bind(member).all():
   await db.prepare("SELECT sku,title,category,cents,stock,active,revision,updated FROM demo_products ORDER BY sku").all();
  if(!rows.success)throw Error('read');
  if(personal)await log(200,'allow','memberView');else await auditOwner(db,resource,'inventoryView');
  return json({items:rows.results});
 }catch{console.error('revive.inventory_unavailable');return deny(503,'storeError')}
}
function withRole(html,role){return html.replace('<body>','<body data-role="'+role+'">')}

