import {reject} from './auth.mjs';

export const catalog = [
  {id:'orderLimit',title:'限制短时间重复下单',area:'订单',impact:'同一顾客可以在一分钟内连续提交多笔订单，可能占用过多库存。',rule:'同一账号每 60 秒最多下 3 单，第 4 单起拒绝。'},
  {id:'priceGuard',title:'防止商品误降价',area:'商品',impact:'一次调价可以直接将售价降到原价的一半以下。',rule:'拒绝单次降价超过 50% 的商品更新。'},
  {id:'returnGuard',title:'减少退货说明中的个人信息',area:'售后',impact:'顾客可能把电话或邮箱写入退货说明，增加个人信息留存。',rule:'退货说明中检测到手机号或邮箱时，要求修改后再提交。'}
];

export function guard(db,shop,audit) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS versions(
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, uid INTEGER, action TEXT, name TEXT, data TEXT, results TEXT
    );
    CREATE TABLE IF NOT EXISTS proposals(
      name TEXT PRIMARY KEY, base INTEGER, at INTEGER, results TEXT
    );
    CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, at INTEGER, version INTEGER, results TEXT);
  `);
  const record = (uid,action,name,data,results) => db.prepare('INSERT INTO versions(at,uid,action,name,data,results) VALUES(?,?,?,?,?,?)')
    .run(Date.now(),uid,action,name,JSON.stringify(data),JSON.stringify(results)).lastInsertRowid;
  const last=()=>db.prepare('SELECT * FROM versions ORDER BY id DESC LIMIT 1').get();
  if(!last()) record(null,'init','',Object.fromEntries(catalog.map(c=>[c.id,false])),[]);
  const current=()=>JSON.parse(last().data);
  // Each undo restores the preceding active set, including after earlier undos.
  function latestEnabled(data) {
    const enabled=catalog.filter(r=>data[r.id]).map(r=>r.id);
    if(!enabled.length)return null;
    return db.prepare("SELECT name FROM versions WHERE action='apply' AND name IN ("+
      enabled.map(()=>'?').join(',')+") ORDER BY id DESC LIMIT 1").get(...enabled)?.name??null;
  }
  const passed=results=>results.length>0&&results.every(r=>r.ok===true);
  function verify(data) {
    const valid=Object.keys(data).length===catalog.length && catalog.every(c=>typeof data[c.id]==='boolean');
    const schema={name:'配置格式',ok:valid,detail:valid?'字段与类型均符合当前规则版本。':'包含未知或无效字段。'};
    if(!valid) return [schema];
    return [schema,...shop.snapshotChecks(data),...shop.verify(data)];
  }
  function patrol(user) {
    const v=last(), checks=verify(JSON.parse(v.data));
    db.prepare('INSERT INTO runs(at,version,results) VALUES(?,?,?)').run(Date.now(),v.id,JSON.stringify(checks));
    db.exec('DELETE FROM runs WHERE id <= (SELECT max(id)-1000 FROM runs)');
    const note='v'+v.id+' · '+checks.filter(c=>c.ok).length+'/'+checks.length+' 项通过';
    audit(user,'巡检',note,passed(checks)?'pass':'block');
    return {message:note,checks};
  }
  function state() {
    const v=last(), data=JSON.parse(v.data);
    const run=db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 1').get();
    const history=db.prepare("SELECT v.id,v.at,v.action,v.name,v.data,v.results,u.name AS actor FROM versions v LEFT JOIN users u ON u.id=v.uid ORDER BY v.id DESC LIMIT 100").all();
    const drafts=db.prepare('SELECT * FROM proposals WHERE base=?').all(v.id);
    return {version:v.id, active:data, undo:latestEnabled(data),
      lastRun:run?{at:run.at,version:run.version,checks:JSON.parse(run.results)}:null,
      rules:catalog.map(rule=>{
        const draft=drafts.find(d=>d.name===rule.id);
        const checks=draft?JSON.parse(draft.results):[];
        return {...rule,at:draft?.at,checks,status:data[rule.id]?'active':draft?(passed(checks)?'ready':'failed'):'open'};
      }),
      versions:history.map(r=>({...r,data:JSON.parse(r.data),results:JSON.parse(r.results)}))};
  }
  function change(user,{action,name,version}) {
    const rule=catalog.find(c=>c.id===name);
    const v=last(), data=JSON.parse(v.data);
    if(!rule||!['test','apply','undo'].includes(action)) reject(400,'不支持这项规则操作。');
    if(v.id!==version) reject(409,'规则已更新，请刷新后重试。');
    const undo=action==='undo';
    if(undo?latestEnabled(data)!==name:data[name]) reject(409,'该操作不适用于当前版本。');
    const next={...data,[name]:!undo};
    if(action==='apply'){
      const draft=db.prepare('SELECT * FROM proposals WHERE name=? AND base=?').get(name,v.id);
      if(!draft||!passed(JSON.parse(draft.results))) reject(409,'请先在副本通过全部验证。');
    }
    const checks=verify(next);
    const saveDraft=()=>db.prepare('INSERT OR REPLACE INTO proposals VALUES (?,?,?,?)').run(name,v.id,Date.now(),JSON.stringify(checks));
    if(action==='test'||!passed(checks)){
      if(!undo) saveDraft();
      const message=passed(checks)?'副本验证通过，尚未应用。':'验证未通过，保留原版本。';
      audit(user,'副本验证',rule.title+' · '+message,passed(checks)?'pass':'block');
      return {message,checks};
    }
    // The enclosing write transaction never exposes an unverified version.
    db.exec('SAVEPOINT publish_rule');
    let health,vid;
    try {
      vid=record(user.id,action,name,next,checks);
      health=verify(current());
      if(!passed(health)) throw new Error('health');
      db.exec('DELETE FROM proposals; RELEASE publish_rule');
    } catch {
      db.exec('ROLLBACK TO publish_rule; RELEASE publish_rule');
      db.prepare('DELETE FROM proposals WHERE name=?').run(name);
      audit(user,'自动回滚',rule.title+' · 健康检查失败，仍使用 v'+v.id,'block');
      return {message:'应用失败，已自动恢复到 v'+v.id,checks:health||[]};
    }
    const message=(undo?'已撤回':'已应用')+' · '+rule.title+' · v'+vid;
    audit(user,undo?'撤回规则':'批准规则',message);
    patrol(user);
    return {message,checks:health};
  }
  return {state,current,change,patrol};
}
