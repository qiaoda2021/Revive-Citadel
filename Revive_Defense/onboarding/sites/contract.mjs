import {siteProfile} from '../profile.mjs';

// This is an allowlist for a host application, not a crawler, proxy target
// or route pattern language. Keep the same decision in the lab and in Node.
export const MAX_ROUTES=48;
export const MAX_BYTES=8*1024*1024;
export const METHODS=Object.freeze(['GET','POST','PUT','PATCH','DELETE']);
export const ROLES=Object.freeze(['guest','member','owner']);

export class SiteError extends Error {}
function check(ok,reason='请按示例提交清单，不要添加其他字段、凭据或业务数据。'){
  if(!ok)throw new SiteError(reason);
}
function fields(obj,names){
  check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(obj))&&Reflect.ownKeys(obj).length===names.length);
  for(const name of names){
    const desc=Object.getOwnPropertyDescriptor(obj,name);
    check(desc?.enumerable&&Object.hasOwn(desc,'value'));
  }
}

export function routePath(path){
  if(path==='/')return true;
  if(typeof path!=='string'||path.length>160||!path.startsWith('/')||path.includes('..'))return false;
  return path.slice(1).split('/').every(part=>
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(part)&&!part.endsWith('.'));
}
export function staticPath(path){
  if(path==='/')return true;
  return routePath(path)&&path.toLowerCase()!=='/index.html'&&
    /\.(?:html|css|js|svg|png|jpe?g|webp|ico|woff2)$/i.test(path)&&
    !/\/(?:aux|prn|con|nul|com[0-9]|lpt[0-9])(?:\.|\/|$)/i.test(path);
}

export function normalize(input){
  fields(input,['version','kind','site','routes']);
  const {kind,version,routes}=input;
  check(version===1&&(kind==='node'||kind==='static'),'仅支持第 1 版静态站和 Node.js 清单。');
  fields(input.site,['id','origin']);
  let site;
  try{site=siteProfile(input.site)}
  catch{throw new SiteError('请核对站点编号与规范 HTTPS 来源，不要填写页面、账号或参数。')}
  check(Array.isArray(routes)&&routes.length>=1&&routes.length<=MAX_ROUTES&&
    Reflect.ownKeys(routes).length===routes.length+1,'请声明 1 至 48 条独立路由。');
  const seen=new Set(),clean=[];
  let total=0;
  for(let i=0;i<routes.length;i++){
    const entry=Object.getOwnPropertyDescriptor(routes,i);
    check(entry?.enumerable&&Object.hasOwn(entry,'value'));
    const row=entry.value;
    const isStatic=kind==='static';
    fields(row,isStatic?['method','path','access','bytes','sha256']:['method','path','access']);
    const {method,path,access}=row;
    check(isStatic?staticPath(path):routePath(path),
      '请使用以 / 开头的固定路径；不要填写域名、查询、通配符、隐藏文件或编码字符。静态首页写 /。');
    check(METHODS.includes(method)&&['public','member','owner'].includes(access),
      '请核对方法和访问范围。支持 GET、POST、PUT、PATCH、DELETE 和 public、member、owner。');
    check(access!=='public'||method==='GET','公开路由只支持 GET。请明确写入操作的授权角色。');
    const key=method+' '+(isStatic?path.toLowerCase():path);
    check(!seen.has(key),'同一路径和方法只能声明一次，静态文件名不区分大小写。');
    seen.add(key);
    const route={method,path,access};
    if(isStatic){
      const {bytes,sha256}=row;
      check(method==='GET'&&access==='public','静态站只接受公开的 GET 页面或资源。');
      check(Number.isSafeInteger(bytes)&&bytes>=0&&bytes<=MAX_BYTES&&typeof sha256==='string'&&
        /^[0-9a-f]{64}$/.test(sha256),'请从本地发布目录重新生成清单，核对文件长度和摘要。');
      total+=bytes;
      check(total<=32*1024*1024,'公开文件合计不能超过 32 MiB。');
      Object.assign(route,{bytes,sha256});
    }
    clean.push(Object.freeze(route));
  }
  if(kind==='static')check(clean.some(r=>r.path==='/'&&r.bytes>0),'静态站需要非空的 / 首页（index.html）。');
  clean.sort((a,b)=>{
    const x=a.path+' '+a.method,y=b.path+' '+b.method;
    return x<y?-1:x>y?1:0;
  });
  return Object.freeze({version,kind,site,routes:Object.freeze(clean)});
}

// The caller must normalize the manifest once and resolve the role on the
// server. Never fall back to a more privileged role or send a request.
export function decide(manifest,{method,path,role}){
  if(!ROLES.includes(role))return {allowed:false,reason:'无法确认身份。'};
  const route=manifest.routes.find(r=>r.path===path&&r.method===method);
  if(!route)return {allowed:false,reason:'清单没有声明此方法和路径。'};
  if(route.access==='public')return {allowed:true,reason:'这是公开的只读入口。'};
  if(route.access===role)return {allowed:true,reason:'身份符合此入口指定的角色。'};
  return {allowed:false,reason:route.access==='member'?'仅限会员，站主身份也不能代替会员。':'仅限站主。'};
}
