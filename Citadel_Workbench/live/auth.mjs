import { randomBytes, createHash, createHmac, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const token = () => randomBytes(32).toString('base64url');
const digest = s => createHash('sha256').update(s).digest('hex');
const cost = {N:32768, r:8, p:3, maxmem:64*1024*1024};
const lifetime = 8 * 3600;
export function reject(status,message) { throw Object.assign(new Error(message),{status}); }

// Bound scrypt memory and worker usage across all sessions in the process.
let deriving=0;
async function passwordHash(password,salt) {
  if(deriving>=2) reject(429,'登录请求繁忙，请稍后再试。');
  deriving++;
  try { return await derive(password,salt,64,cost); }
  finally { deriving--; }
}

export function accounts(db, secure=false, initialKey='', protectedLocal=false) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL,
      salt TEXT NOT NULL, hash BLOB NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON users(role) WHERE role='owner';
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, uid INTEGER REFERENCES users(id), expires INTEGER NOT NULL
    );
  `);
  const ownerExists = () => !!db.prepare("SELECT 1 FROM users WHERE role='owner'").get();
  let setup = ownerExists() ? '' : (initialKey || token());
  // Cookies on the same host share a namespace across ports. Starting the
  // protected local store must not replace a legacy workspace login.
  const cookieName = secure ? '__Host-revive' : protectedLocal ? 'revive_ready' : 'revive_local';
  const id = req => digest(req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1) || '');
  // Public UI change detector only. Never send the cookie or its stored digest.
  // A restart rotates the key and harmlessly resets open tabs' preferences.
  const viewKey = randomBytes(32);
  const viewTag = req => createHmac('sha256',viewKey).update(id(req)).digest('hex').slice(0,32);
  function cookie(res,value,age) {
    const path=!secure&&protectedLocal?'/api/revive/':'/';
    res.setHeader('Set-Cookie',cookieName+'='+value+'; Path='+path+'; SameSite=Strict; HttpOnly; Max-Age='+age+(secure?'; Secure':''));
  }
  function current(req) {
    return db.prepare('SELECT id,name,role FROM users JOIN sessions ON uid=id WHERE digest=? AND expires>?').get(id(req),Date.now());
  }
  function revoke(req) {
    db.prepare('DELETE FROM sessions WHERE digest=? OR expires<=?').run(id(req),Date.now());
  }
  function logout(req,res) {
    revoke(req);
    cookie(res,'',0);
  }
  async function login(req,res,action,input) {
    if(!['setup','register','login'].includes(action)) reject(400,'未知操作。');
    const {name,password,key} = input??{};
    if(typeof name!=='string'|| !/^[\p{L}\p{N}_.-]{2,32}$/u.test(name) || typeof password!=='string'||password.length<12||password.length>128)
      reject(400,'用户名用 2–32 个字母、汉字、数字或 _.-，密码需 12–128 位。');
    if(action==='setup' && (!setup || key!==setup || ownerExists())) reject(403,'初始化码无效或已完成初始化。');
    if(action==='register' && !secure && !ownerExists()) reject(403,'请等待店主完成初始化。');
    const old=action==='login'?db.prepare('SELECT salt,hash FROM users WHERE name=?').get(name):null;
    const salt=old?.salt??token();
    const hash=await passwordHash(password,salt);
    if(action==='login' && (!old || !timingSafeEqual(old.hash,hash))) reject(401,'账号或密码有误。');

    // Hold no database lock during scrypt. Commit identity and session together.
    const session=token();
    let user;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(action!=='login') {
        if(action==='setup' && (!setup || key!==setup || ownerExists())) reject(409,'已完成初始化。');
        const result=db.prepare('INSERT INTO users(name,role,salt,hash) VALUES (?,?,?,?) ON CONFLICT(name) DO NOTHING')
          .run(name,action==='setup'?'owner':'member',salt,hash);
        if(!result.changes) reject(409,'用户名已存在。');
      }
      user=db.prepare('SELECT id,name,role FROM users WHERE name=? AND salt=? AND hash=?').get(name,salt,hash);
      if(!user) reject(401,'账号或密码有误。');
      revoke(req);
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(session),user.id,Date.now()+lifetime*1000);
      db.exec('COMMIT');
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
    if(action==='setup') setup='';
    cookie(res,session,lifetime);
    return user;
  }
  return {current,login,logout,ownerExists,viewTag,get setupKey(){return setup}};
}
