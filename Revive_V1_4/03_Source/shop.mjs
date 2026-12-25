// Server only: the starter catalog is masked; new private fields are generated at first use.
const starter=/*CATALOG*/[];
const orderConsole=/*ORDER_UI*/'';
const initialized=new WeakSet();
async function seedCatalog(db){
 if(initialized.has(db))return;
 const existing=await db.prepare('SELECT (SELECT count(*) FROM demo_customers) AS clients,(SELECT count(*) FROM demo_orders) AS orders').first();
 if(existing.clients===72&&existing.orders===180){initialized.add(db);return}
 if(existing.clients||existing.orders)throw Error('incomplete catalog');
 const customers=[],orders=[];
 for(const c of starter){
  const code=crypto.randomUUID().slice(0,8);
  customers.push([c.id,c.alias,c.city,c.tier,c.joined,c.alias[0]+'·模拟会员 '+c.id,
    '000-DEMO-'+code+'-'+c.tail,'shop.'+code+'@example.invalid',c.city+'市 · 虚构街区 · 样本楼 '+code]);
  for(const o of c.orders){
   const t=o.claim;
   orders.push([o.id,c.id,o.date,...o.product,o.amount,o.state,t?.id??null,t?.date??null,t?.reason??null,t?.note[0]??null,t?.note[1]??null]);
  }
 }
 // One bounded transaction. Concurrent cold starts cannot replace an existing account or status.
 const stmts=[];
 function fill(table,cols,items){
  const fields=cols.split(',').map((_,i)=>"json_extract(value,'$["+i+"]')").join(',');
  for(let i=0;i<items.length;i+=30)stmts.push(db.prepare('INSERT OR IGNORE INTO '+table+' ('+cols+') SELECT '+fields+' FROM json_each(?)').bind(JSON.stringify(items.slice(i,i+30))));
 }
 fill('demo_customers','id,alias,city,tier,joined,display,phone,email,address',customers);
 fill('demo_orders','id,customer,ordered,product,english,amount,state,ticket,opened,reason,note,translation',orders);
 const results=await db.batch(stmts);if(results.some(r=>!r.success))throw Error('seed failed');
 initialized.add(db);
}
function identity(request,env){
 const id=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email');
 const expected=env?.REVIVE_OWNER_EMAIL?.trim().toLowerCase();
 const authenticated=!!id&&!!email;
 return {authenticated,owner:!!(authenticated&&expected&&email.trim().toLowerCase()===expected)};
}
async function publicProjection(db){
 const [customers,orders]=await db.batch([
  db.prepare('SELECT id,alias,city,tier,joined,substr(phone,-4) AS tail FROM demo_customers ORDER BY id'),
  db.prepare('SELECT id,customer,ordered,product,english,amount,state,ticket,opened,reason,note,translation FROM demo_orders ORDER BY ordered DESC,id')
 ]);
 if(!customers.success||!orders.success||customers.results.length!==72||orders.results.length!==180)throw Error('catalog unavailable');
 const byId=new Map(customers.results.map(c=>[c.id,{id:c.id,alias:c.alias,city:c.city,tier:c.tier,joined:c.joined,tail:c.tail,orders:[]}]));
 for(const o of orders.results)byId.get(o.customer).orders.push({
  id:o.id,date:o.ordered,product:[o.product,o.english],amount:o.amount,state:o.state,
  claim:o.ticket?{id:o.ticket,date:o.opened,reason:o.reason,note:[o.note,o.translation]}:null
 });
 return [...byId.values()];
}
async function saveDecision(db,proposal){
 const {id,revision,from,to}=proposal;
 const stamp=crypto.randomUUID(),at=Date.now();
 const result=await db.batch([
  db.prepare('UPDATE demo_orders SET state=?,revision=revision+1,stamp=? WHERE id=? AND revision=? AND state=? AND ticket IS NOT NULL RETURNING revision').bind(to,stamp,id,revision,from),
  db.prepare('INSERT INTO demo_changes(id,order_id,at,previous,current,revision) SELECT stamp,id,?,?,state,revision FROM demo_orders WHERE id=? AND stamp=?').bind(at,from,id,stamp),
  db.prepare("INSERT INTO guard_events(at,method,resource,status,decision,reason,priority,wait) SELECT at,'POST','decision',200,'allow','orderChange',0,0 FROM demo_changes WHERE id=?").bind(stamp)
 ]);
 if(result.some(r=>!r.success))throw Error('write failed');
 return result[0].results.length===1;
}
async function shop(request,url,env,ctx,network){
 const path=url.pathname,view=path==='/admin/orders',pub=path==='/api/shop',write=path==='/api/owner/decision',detail=path==='/api/owner/profile';
 const resource=pub?'directory':write?'decision':detail?'profile':'orders';
 const {authenticated,owner}=identity(request,env);
 async function deny(status,reason,wait=0){
  await persist(env,ctx,request,resource,status,status===429?'limit':status===503?'error':'deny',[reason],wait);
  return json({error:reason},status,status===429?{'Retry-After':String(wait)}:{});
 }
 if(!pub&&!owner){
  if(view&&request.method==='GET'){
   await persist(env,ctx,request,resource,authenticated?403:200,authenticated?'deny':'login',[authenticated?'ownerOnly':'signIn']);
   return privateReply(entry(authenticated).replaceAll('%2Fadmin','%2Fadmin%2Forders'),authenticated?403:200);
  }
  return deny(authenticated?403:401,authenticated?'ownerOnly':'signIn');
 }
 if(request.method!==(write?'POST':'GET'))return deny(405,'verb');
 if(view){await persist(env,ctx,request,resource,200,'allow',['orderView']);return privateReply(orderConsole)}
 if(pub){
  const outcome=gate.decide({route:'catalog',network,type:'read'},clock=Math.max(clock,Date.now()));
  if(outcome.status===429)return deny(429,'volume',outcome.retryAfter);
 }
 if(!env?.DB)return deny(503,'storeError');
 if((!detail&&url.search)||(detail&&(Array.from(url.searchParams).length!==1||!/^U[0-9]{4}$/.test(url.searchParams.get('id')||''))))return deny(400,'badInput');
 try{
  if(write){
   if(request.headers.get('origin')!==url.origin||request.headers.get('x-revive-action')!=='claim'||
      request.headers.get('content-type')!=='application/json')return deny(403,'origin');
   let input;
   try{
    const reader=request.body.getReader(),bytes=new Uint8Array(512);
    let offset=0;
    while(true){
     const {done,value}=await reader.read();if(done)break;
     if(offset+value.byteLength>512){reader.cancel().catch(()=>{});return deny(400,'badInput')}
     bytes.set(value,offset);offset+=value.byteLength;
    }
    input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,offset)));
   }catch{return deny(400,'badInput')}
   if(!input||Object.keys(input).sort().join(',')!=='from,id,revision,to'||typeof input.id!=='string'||!/^R\d{6}$/.test(input.id)||
      !Number.isSafeInteger(input.revision)||input.revision<0||
      !(input.from==='review'&&['refunded','declined'].includes(input.to)||input.to==='review'&&['refunded','declined'].includes(input.from)))return deny(400,'badInput');
   await seedCatalog(env.DB);
   if(!await saveDecision(env.DB,input))return deny(409,'stale');
   return json({ok:true});
  }
  await seedCatalog(env.DB);
  if(pub){
   const rows=await publicProjection(env.DB);
   await persist(env,ctx,request,resource,200,'allow',['masked']);
   return json({synthetic:true,customers:rows});
  }
  if(detail){
   const data=await env.DB.prepare('SELECT id,display,phone,email,address FROM demo_customers WHERE id=?').bind(url.searchParams.get('id')).first();
   if(!data)return deny(404,'missing');
   await auditOwner(env.DB,resource,'profileView');return json(data)
  }
  const [orders,history]=await env.DB.batch([
   env.DB.prepare("SELECT o.id,o.customer,c.alias,c.city,o.ordered,o.product,o.amount,o.ticket,o.opened,o.reason,o.state,o.revision FROM demo_orders o JOIN demo_customers c ON c.id=o.customer ORDER BY CASE WHEN o.state='review' THEN 0 WHEN o.ticket IS NOT NULL THEN 1 ELSE 2 END,o.ordered DESC,o.id"),
   env.DB.prepare('SELECT order_id,at,previous,current,revision FROM demo_changes ORDER BY at DESC LIMIT 20')
  ]);
  if(!orders.success||!history.success)throw Error('orders');
  await auditOwner(env.DB,resource,'orderView');return json({orders:orders.results,history:history.results});
 }catch{console.error('revive.shop_unavailable');return deny(503,'storeError')}
}
async function auditOwner(db,resource,reason){
 const r=await db.prepare("INSERT INTO guard_events(at,method,resource,status,decision,reason,priority,wait) VALUES(?,'GET',?,200,'allow',?,0,0)").bind(Date.now(),resource,reason).run();
 if(!r.success)throw Error('audit failure');
}
