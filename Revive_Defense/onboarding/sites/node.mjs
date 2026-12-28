import {STATUS_CODES} from 'node:http';
import {decide,normalize,routePath,SiteError} from './contract.mjs';

function reject(res,status){
  if(res.destroyed||res.writableEnded)return;
  if(res.headersSent)return res.destroy();
  // A failed handler may have staged its own cookies, lengths or status text.
  for(const name of res.getHeaderNames())res.removeHeader(name);
  res.writeHead(status,STATUS_CODES[status],{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',Connection:'close'
  });
  if(res.req.method==='HEAD')return res.end();
  res.end(JSON.stringify({error:status>=500?'服务暂时不可用。':'此入口不接受该请求。'}));
}

function bound(req,host){
  const values=req.headersDistinct?.host;
  return req.headers?.host===host&&values?.length===1&&values[0]===host;
}
const headersOf=req=>JSON.stringify([req.headers,req.headersDistinct,req.rawHeaders]);

// Install as the only HTTP request listener. The host app owns authentication,
// CSRF, business-object permissions, request bodies, timeouts and the response.
// identify(req) reads a server session, returns a role string and must not
// rewrite the request. handle(req,res,role) receives the original stream.
// This listener neither opens sockets nor handles upgrades or CONNECT.
export function protectNode(manifest,options){
  const plan=normalize(manifest);
  if(plan.kind!=='node')throw new SiteError('此入口只接受 Node.js 站点清单。');
  const identify=options&&Object.getOwnPropertyDescriptor(options,'identify')?.value;
  const handle=options&&Object.getOwnPropertyDescriptor(options,'handle')?.value;
  if(typeof identify!=='function'||typeof handle!=='function')
    throw new SiteError('请提供服务端身份识别和业务处理函数。');
  const host=new URL(plan.site.origin).host;
  const seen=new WeakSet();
  return async function listener(req,res){
    if(seen.has(req))return;
    seen.add(req);
    const {method,url:path}=req;
    if(!bound(req,host))return reject(res,403);
    // Exact raw targets only. Never decode, canonicalize, or strip a query.
    if(!routePath(path))return reject(res,400);
    if(!plan.routes.some(r=>r.method===method&&r.path===path))return reject(res,403);

    let role;
    try{
      const headers=headersOf(req);
      role=await identify(req);
      if(req.socket.destroyed||res.destroyed||res.writableEnded)return;
      if(req.method!==method||req.url!==path||!bound(req,host)||
        headersOf(req)!==headers)return reject(res,403);
    }catch{return reject(res,503)}
    if(!decide(plan,{method,path,role}).allowed)return reject(res,403);
    // No implicit forwarding, fallback handler or replay after a failed write.
    try{await handle(req,res,role)}
    catch{reject(res,500)}
  };
}
