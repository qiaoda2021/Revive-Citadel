// The store operator controls the kit. Receipts bind files to this local
// setup session, not to an independently attested server or deployment.
import {createPublicKey,createHash,createHmac,generateKeyPairSync,randomBytes,sign,verify,timingSafeEqual} from 'node:crypto';

export const release='888e852f9ca2670743ebd330be2168cd7d601aee4e7f1f046090eaa6d0ab2ec6';
export const previousRelease='8fa5c1d99888b98542ea8bb728865f65d65b4eebe7788923547e365f326b6e8f';
// Keep issued generations usable with their original private kit.
// Never use a historic version to build or validate a new installer.
export const savedReleases=Object.freeze([release,previousRelease,
  '7c786d257afc18e9d9e7a782dcbe29cb1a2ebae850bf085d2d593711a69b24d1',
  'af4d23ed171e16214c328658d67f83ef75c2e19394cd5ce381bb633d1ac191b8',
  'fb096c3461f7ba72f64db683d8cec9a485bed0448466da06287fc017b4753da5',
  'f759eb222c0a9d0b3fd3f28a295e0d2388f827cf1ba816d278f8ea6184c4dbc7',
  '8804885444f58d62e37870194e664a11f417c4ec3e0ebfec10824e936dbec4f7',
  'e0e5dcf4de4a669ece1e9580e9a99a9fc33da7c11c67209aa7d85ec9f9f8d21d',
  '447e9105bcc0cfe91c6c808a85b76206da6f5f4e2310e2250221584a34c57ea3',
  'c58b8b3c6fd36cd9fe1166cfb4c44396eedc313ac6649635441ebca9726c4ee4',
  'c985b7188c7a763a4057f2a60e2eea717535722d9e73b2b478dc43435b69855f']);
export const digest=data=>createHash('sha256').update(data).digest('hex');
export const random=()=>randomBytes(32).toString('base64url');
const bytes=data=>Buffer.from(JSON.stringify(data));
const day=86400000;
function required(condition){
  if(!condition)throw Error('站点证明无效或已过期');
}
export function canonical(value){
  required(typeof value==='string'&&value.length<=260);
  const host=value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'');
  required(host.length<=243&&host.includes('.')&&host.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)));
  required(/\.[a-z]{2,63}$/.test(host)&&!/(^|\.)(test|example|invalid|localhost|onion|local|internal|lan|home\.arpa|example\.(com|net|org))$/.test(host));
  const origin='https://'+host;
  required(new URL(origin).origin===origin);
  return origin;
}
export function newBinding(site,now=Date.now()){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519',{
    privateKeyEncoding:{format:'pem',type:'pkcs8'},publicKeyEncoding:{format:'pem',type:'spki'}
  });
  return {privateKey,binding:{version:1,site,release,publicKey,receiptKey:random(),created:now}};
}
export function validateBinding(b){
  // Only the current release may enter the kit builder or operator CLI.
  required(b?.release===release);
  return proofSite(b);
}
function proofSite(b){
  required(b?.version===1&&savedReleases.includes(b.release)&&/^rv-[0-9a-f]{12}$/.test(b.site?.id)&&
    Object.keys(b.site).length===2&&b.site.origin===canonical(b.site.origin)&&
    /^[\w-]{43}$/.test(b.receiptKey)&&typeof b.publicKey==='string'&&Number.isSafeInteger(b.created));
  required(typeof b.site.id==='string'&&typeof b.receiptKey==='string'&&b.created>=0&&
    b.publicKey.length<256&&b.publicKey.startsWith('-----BEGIN PUBLIC KEY-----'));
  const key=createPublicKey(b.publicKey);
  required(key.asymmetricKeyType==='ed25519'&&key.export({format:'pem',type:'spki'})===b.publicKey);
  return b.site;
}
const context=b=>({site:proofSite(b),version:1,release:b.release,request:digest(b.publicKey)});
function validateChecks(list){
  required(Array.isArray(list)&&list.length>0&&list.length<=48);
  return list.map(item=>{
    required(item?.passed===true&&[item.title,item.detail].every(field=>
      typeof field==='string'&&field.length>0&&field.length<=240&&!/[\x00-\x1f\x7f]/.test(field)));
    return {title:item.title,detail:item.detail,passed:true};
  });
}
function validGeneration(value){
  required(Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER);
  return value;
}
export function receipt(b,kind,checks,approval=null,at=Date.now(),generation=approval?.body?.generation??0){
  required(['install','ready','active','withdrawn'].includes(kind));
  required(Number.isSafeInteger(at)&&at>=b.created-300000);
  if(kind==='active'){
    verifyApproval(b,approval,at);
    required(at>=approval.body.at);
  }
  const body={...context(b),kind,at,checks:validateChecks(checks),
    approval:kind==='active'?digest(bytes(approval)):null,
    ...(kind==='withdrawn'?{generation:validGeneration(generation)}:{})};
  return {body,mac:createHmac('sha256',b.receiptKey).update(bytes(body)).digest('hex')};
}
export function readReceipt(b,text,kind,approval=null,now=Date.now()){
  required(typeof text==='string'&&Buffer.byteLength(text)<=32768);
  const {body,mac}=JSON.parse(text);
  required(Number.isSafeInteger(body?.at)&&body.at>=b.created-300000&&
    body.at<=now+300000&&now-body.at<day&&/^[0-9a-f]{64}$/.test(mac));
  if(kind==='active')verifyApproval(b,approval,now);
  if(kind==='withdrawn')required(approval?.body?.scope===managedScope&&
    body.generation===validGeneration(approval.body.generation));
  const expected=receipt(b,kind,body.checks,approval,body.at);
  required(bytes(expected.body).equals(bytes(body))&&timingSafeEqual(Buffer.from(mac),Buffer.from(expected.mac)));
  return expected.body.checks;
}
export const managedScope='install-and-switch-ingress';
const manualScope='start-private-services';
export function approve(b,privateKey,dna,now=Date.now(),scope=manualScope,generation=0){
  required([manualScope,managedScope].includes(scope));
  required(dna?.ok===true&&Array.isArray(dna.rules)&&dna.rules.length>0&&dna.rules.every(rule=>rule.passed===true));
  const body={...context(b),scope,...(scope===managedScope?{generation:validGeneration(generation)}:{}),
    dna:digest(bytes(dna)),at:now,expires:now+day};
  return {body,signature:sign(null,bytes(body),privateKey).toString('base64url')};
}
export function verifyApproval(b,approval,now=Date.now(),requiredScope){
  const {body,signature}=approval;
  required(typeof signature==='string'&&/^[\w-]{86}$/.test(signature)&&
    Buffer.from(signature,'base64url').toString('base64url')===signature);
  const scope=body.scope;
  required([manualScope,managedScope].includes(scope)&&(!requiredScope||scope===requiredScope));
  const expected={...context(b),scope,...(scope===managedScope?{generation:validGeneration(body.generation)}:{}),
    dna:body.dna,at:body.at,expires:body.at+day};
  required(Number.isSafeInteger(body.at)&&body.at>=b.created&&body.at<=now+300000&&now<body.expires&&
    /^[0-9a-f]{64}$/.test(body.dna)&&bytes(expected).equals(bytes(body))&&
    verify(null,bytes(body),b.publicKey,Buffer.from(signature,'base64url')));
}
