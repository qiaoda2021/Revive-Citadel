import {DatabaseSync} from 'node:sqlite';
import {reject} from './auth.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS products(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
    cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000000),
    stock INTEGER NOT NULL CHECK(stock>=0), active INTEGER NOT NULL CHECK(active IN (0,1)),
    version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS orders(
    id INTEGER PRIMARY KEY, product INTEGER NOT NULL REFERENCES products(id),
    name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
    cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000000),
    uid INTEGER NOT NULL REFERENCES users(id), at INTEGER NOT NULL CHECK(at>0),
    status TEXT NOT NULL DEFAULT 'placed' CHECK(status IN ('placed','requested','returned','declined')),
    reason TEXT NOT NULL DEFAULT '',
    CHECK((status='placed' AND reason='') OR (status!='placed' AND length(trim(reason)) BETWEEN 1 AND 500))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS orders_by_user ON orders(uid,at);
  CREATE TABLE IF NOT EXISTS order_operations(
    order_id INTEGER PRIMARY KEY REFERENCES orders(id),
    uid INTEGER NOT NULL REFERENCES users(id),
    operation_id TEXT NOT NULL CHECK(length(operation_id)=36),
    product_version INTEGER NOT NULL CHECK(product_version>0),
    UNIQUE(uid,operation_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS favorites(
    uid INTEGER NOT NULL REFERENCES users(id), product INTEGER NOT NULL REFERENCES products(id),
    PRIMARY KEY(uid,product)
  ) STRICT;
`;
const positive = n => Number.isSafeInteger(n) && n>0;
const operationPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const confirmation=id=>'已创建订单 #'+id;
const clean = (s,max) => typeof s==='string' && s.trim().length>0 && s.length<=max && !s.includes('\0');
function hasContact(text) {
  const plain=text.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'');
  return /[^\s@]+\s*@\s*[^\s@.]+(?:\s*\.\s*[^\s@.]+)+/u.test(plain)
    || /(?:1[3-9]\d{9}|\+\d{8,15})/.test(plain.replace(/[\s()\-.]/g,''));
}

// user comes from the server session. The caller holds BEGIN IMMEDIATE for writes.
export function shop(db) {
  db.exec(schema);
  function read(user) {
    const owner=user?.role==='owner';
    const products=db.prepare('SELECT * FROM products WHERE active=1 OR ? ORDER BY id DESC')
      .all(Number(owner)).map(p=>({...p,active:!!p.active}));
    const orders=user?db.prepare(`SELECT o.*, u.name AS customer FROM orders o JOIN users u ON u.id=o.uid
      WHERE o.uid=? OR ? ORDER BY o.id DESC`).all(user.id,Number(owner)):[];
    // A receipt is only an index into the signed-in buyer's own orders.
    // Neither the owner view nor legacy rows should gain an extra field.
    if(user?.role==='member'){
      const receipts=db.prepare('SELECT order_id,operation_id FROM order_operations WHERE uid=?').all(user.id);
      const keys=new Map(receipts.map(r=>[r.order_id,r.operation_id]));
      for(const order of orders)if(keys.has(order.id))order.operationId=keys.get(order.id);
    }
    const favorites=user?db.prepare('SELECT product FROM favorites WHERE uid=? ORDER BY product').all(user.id).map(r=>r.product):[];
    const customers=owner?db.prepare("SELECT id,name FROM users WHERE role='member' ORDER BY id DESC").all():[];
    return {products,orders,favorites,customers};
  }
  function submit(user,action,input,policy) {
    if(!user) reject(401,'请先登录。');
    if(!input || typeof input!=='object' || Array.isArray(input)) reject(400,'请检查提交的内容。');
    const {id,version,name,cents,stock,active,saved,reason,accept}=input;
    if(!['product','decision','order','return','favorite'].includes(action)) reject(400,'不支持这项商城操作。');
    const ownerAction=action==='product'||action==='decision';
    if(user.role!==(ownerAction?'owner':'member')) reject(403,ownerAction?'此操作仅限店主。':'请使用顾客账号操作。');
    const create=action==='product' && id==null;
    if(!create && !positive(id)) reject(400,'编号无效。');
    if(action==='product') {
      if(!clean(name,80)||!positive(cents)||cents>100000000||!Number.isSafeInteger(stock)||stock<0||stock>1000000||typeof active!=='boolean')
        reject(400,'请填写商品名称、有效价格及整数库存。');
      if(create) {
        const result=db.prepare('INSERT INTO products(name,cents,stock,active) VALUES(?,?,?,?)').run(name.trim(),cents,stock,+active);
        return {message:'已新增商品 #'+result.lastInsertRowid};
      }
      const old=db.prepare('SELECT cents,version FROM products WHERE id=?').get(id);
      if(!old) reject(404,'找不到商品。');
      if(version!==old.version) reject(409,'商品已变化，请刷新后重试。');
      if(policy.priceGuard && cents*2<old.cents) reject(409,'单次降价不能超过 50%。');
      db.prepare('UPDATE products SET name=?,cents=?,stock=?,active=?,version=version+1 WHERE id=?')
        .run(name.trim(),cents,stock,+active,id);
      return {message:'已更新商品 #'+id};
    }
    if(action==='favorite') {
      if(typeof saved!=='boolean') reject(400,'请选择收藏状态。');
      if(saved) {
        if(!db.prepare('SELECT id FROM products WHERE id=? AND active=1').get(id)) reject(404,'商品未上架。');
        db.prepare('INSERT OR IGNORE INTO favorites(uid,product) VALUES(?,?)').run(user.id,id);
      } else db.prepare('DELETE FROM favorites WHERE uid=? AND product=?').run(user.id,id);
      return {message:(saved?'已收藏商品 #':'已取消收藏 #')+id};
    }
    if(action==='order') {
      const keyed=Object.hasOwn(input,'operationId');
      if(keyed){
        const {operationId}=input;
        if(typeof operationId!=='string'||!operationPattern.test(operationId)||!positive(version)||
           Object.keys(input).length!==3||!Object.hasOwn(input,'id')||!Object.hasOwn(input,'version'))
          reject(400,'下单信息无效。');
        // Compare the entire purchase intent before consulting today's stock,
        // listing, version or order quota. The original price lives on orders.
        const prior=db.prepare(`SELECT o.id,o.product,r.product_version FROM order_operations r
          JOIN orders o ON o.id=r.order_id AND o.uid=r.uid WHERE r.uid=? AND r.operation_id=?`)
          .get(user.id,operationId);
        if(prior){
          if(prior.product!==id||prior.product_version!==version)reject(409,'本次下单信息不一致，请核对原订单。');
          return {message:confirmation(prior.id),replayed:true};
        }
      }
      const now=Date.now();
      const p=db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(id);
      if(!p) reject(404,'商品未上架。');
      if(version!==p.version) reject(409,'商品已变化，请刷新后确认价格和库存。');
      if(!p.stock) reject(409,'库存不足。');
      if(policy.orderLimit && db.prepare('SELECT count(*) AS n FROM orders WHERE uid=? AND at>?').get(user.id,now-60000).n>=3)
        reject(429,'每 60 秒最多下 3 单，请稍后重试。');
      db.prepare('UPDATE products SET stock=stock-1, version=version+1 WHERE id=?').run(id);
      const result=db.prepare('INSERT INTO orders(product,name,cents,uid,at) VALUES(?,?,?,?,?)').run(id,p.name,p.cents,user.id,now);
      if(keyed)db.prepare('INSERT INTO order_operations(order_id,uid,operation_id,product_version) VALUES(?,?,?,?)')
        .run(result.lastInsertRowid,user.id,input.operationId,version);
      return {message:confirmation(result.lastInsertRowid)};
    }
    if(action==='return') {
      if(!clean(reason,500)) reject(400,'退货说明需填写 1–500 个字符。');
      if(policy.returnGuard && hasContact(reason)) reject(422,'请移除说明中的邮箱和手机号。');
      const result=db.prepare("UPDATE orders SET status='requested',reason=? WHERE id=? AND uid=? AND status='placed'").run(reason.trim(),id,user.id);
      if(!result.changes) reject(409,'没有可申请退货的对应订单。');
      return {message:'已提交退货申请 #'+id};
    }
    if(typeof accept!=='boolean') reject(400,'请选择处理结果。');
    const row=db.prepare("UPDATE orders SET status=? WHERE id=? AND status='requested' RETURNING product")
      .get(accept?'returned':'declined',id);
    if(!row) reject(409,'未找到待处理的退货申请。');
    if(accept) db.prepare('UPDATE products SET stock=stock+1, version=version+1 WHERE id=?').run(row.product);
    return {message:(accept?'已同意退货并恢复库存 #':'已拒绝退货 #')+id};
  }
  // Keep the original string result for standalone shop consumers.
  return {read,write:(...args)=>submit(...args).message,submit,verify,snapshotChecks:()=>snapshotChecks(db)};
}

function isolated(run) {
  const copy=new DatabaseSync(':memory:');
  try {
    copy.exec('CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT, role TEXT);');
    const service=shop(copy);
    copy.exec('BEGIN IMMEDIATE');
    return run(copy,service);
  } finally { copy.close(); }
}

// Only project operational columns. Credentials, account names and notes never leave the source.
function snapshotChecks(db) {
  const name='商城数据副本';
  try {
    return isolated(copy=>{
      const tables=[
        ['users',"id,'顾客'||id,role",3],
        ['products','id,name,cents,stock,active,version',6],
        ['orders',`id,product,name,cents,uid,at,status,
          CASE WHEN length(reason)>500 THEN NULL WHEN trim(reason)='' THEN '' ELSE '*' END`,8],
        ['favorites','uid,product',2]
      ];
      const counts={};
      for(const [table,fields,n] of tables) {
        const insert=copy.prepare('INSERT INTO '+table+' VALUES ('+Array(n).fill('?').join(',')+')');
        counts[table]=0;
        for(const row of db.prepare('SELECT '+fields+' FROM '+table).iterate()) {
          insert.run(...Object.values(row));
          counts[table]++;
        }
      }
      const invalid=copy.prepare(`SELECT 1 FROM users u JOIN
        (SELECT uid FROM orders UNION SELECT uid FROM favorites) a ON a.uid=u.id WHERE u.role!='member' LIMIT 1`).get();
      if(invalid) return [{name,ok:false,detail:'订单或收藏关联了非顾客账号。'}];
      return [{name,ok:true,detail:counts.products+' 件商品、'+counts.orders+' 笔订单、'+counts.favorites+' 条收藏通过数据约束和关联检查。'}];
    });
  } catch {
    return [{name,ok:false,detail:'无法建立一致的商城数据副本，请检查商品、订单与账号关联。'}];
  }
}

// Exercise both permitted and denied operations through the live service in an empty database.
function verify(policy) {
  const results=[];
  function check(name,detail,fn) {
    let ok=false;
    try {
      ok=isolated((copy,s)=>{
        copy.exec("INSERT INTO users VALUES(1,'甲','owner'),(2,'乙','member'),(3,'丙','member')");
        const owner={id:1,role:'owner'},a={id:2,role:'member'},b={id:3,role:'member'};
        const product={name:'样本',cents:1000,stock:10,active:true};
        s.write(owner,'product',product,policy);
        const item=()=>s.read(owner).products[0];
        const order=user=>s.write(user,'order',item(),policy);
        const change=cents=>s.write(owner,'product',{...item(),cents},policy);
        const request=(user,reason)=>s.write(user,'return',{id:1,reason},policy);
        return fn({s,owner,a,b,item,order,change,request})===true;
      });
    } catch { ok=false; }
    results.push({name,ok,detail:ok?detail:'隔离测试结果与预期不符。'});
  }
  const denied=(fn,status)=>{
    try {fn();return false} catch(e){if(e.status!==status)throw e;return true}
  };
  check('订单隔离','顾客只能查看并申请退回自己的订单。',({s,a,b,order,request})=>{
    order(a);
    return s.read(a).orders.length===1 && s.read(b).orders.length===0 &&
      denied(()=>request(b,'退货'),409) && !!request(a,'退货');
  });
  check('调价快照','旧订单保留成交价，新订单使用最新价。',({s,a,order,change})=>{
    order(a);change(1200);order(a);
    const [newer,older]=s.read(a).orders;
    return newer.cents===1200 && older.cents===1000;
  });
  check('收藏隔离','不同账号分别维护自己的收藏。',({s,a,b})=>{
    s.write(a,'favorite',{id:1,saved:true},policy);
    s.write(b,'favorite',{id:1,saved:false},policy);
    return s.read(a).favorites[0]===1 && s.read(b).favorites.length===0;
  });
  check('重复下单',policy.orderLimit?'第 4 单被拒绝，其他账号仍可下单。':'限制关闭，允许第 4 单。',({a,b,order,item})=>{
    order(a);order(a);order(a);
    const blocked=denied(()=>order(a),429);
    order(b);
    return blocked===policy.orderLimit && item().stock===(blocked?6:5);
  });
  check('降价保护',policy.priceGuard?'允许降价一半，超出一半则拒绝。':'保护关闭，允许降价超过一半。',({change,item})=>{
    change(500);
    const blocked=denied(()=>change(249),409);
    return blocked===policy.priceGuard && item().cents===(blocked?500:249);
  });
  check('退货说明',policy.returnGuard?'拒绝含联系方式的说明，允许普通说明。':'过滤关闭，允许带邮箱的说明。',({a,order,request})=>{
    order(a);
    const blocked=denied(()=>request(a,'联系 buyer@example.org'),422);
    return blocked===policy.returnGuard && (!blocked || (denied(()=>request(a,'138 0000 0000'),422) && !!request(a,'尺码不合适')));
  });
  return results;
}
