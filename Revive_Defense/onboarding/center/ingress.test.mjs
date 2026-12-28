import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer,request} from 'node:https';
import {request as forward} from 'node:http';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {workspace} from '../../../Citadel_Workbench/live/server.mjs';
import {startAgent} from '../../standalone/agent.mjs';
import {isolated} from '../../staging/run.mjs';
import windowsOpenSSL from '../../staging/windows-openssl.cjs';
import {random} from './proof.mjs';
import {verifyIngress} from './connect.mjs';

const host='127.0.0.1',domain='shop.example.test';
const site={origin:'https://'+domain,id:'rv-abc012def345'};

function fixture(){
  return isolated(dir=>{
    const exe=process.platform==='win32'?windowsOpenSSL():'/usr/bin/openssl';
    const file=join(dir,'ephemeral.key');
    const cert=execFileSync(exe,['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
      '-nodes','-days','1','-keyout',file,'-subj','/CN='+domain,'-addext','subjectAltName=DNS:'+domain],
    {cwd:dir,timeout:10000,windowsHide:true,stdio:'pipe'});
    return {cert,key:readFileSync(file)};
  });
}
async function listen(t,server){
  server.listen(0,host);
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  return server.address().port;
}

test('本机 HTTPS 检查经过独立代理和内存店铺，拒绝未初始化及证书域名不符',async t=>{
  const {cert,key}=fixture(),proxySecret=random(),secret=random();
  const {server,auth}=workspace({origin:site.origin,interval:0,filename:':memory:',ai:{}});
  const storePort=await listen(t,server);
  const [serve]=server.listeners('request');
  server.off('request',serve);
  server.on('request',(req,res)=>{
    if(req.headers['x-revive-link']!==secret)return res.writeHead(403).end();
    delete req.headers['x-revive-link'];
    serve(req,res).catch(()=>res.destroy());
  });
  const agent=await startAgent({port:storePort,secret,cookieName:'__Host-revive',available:()=>true},
    {origin:site.origin,proxySecret});
  t.after(agent.close);
  const front=createServer({cert,key},(req,res)=>{
    if(req.socket.servername!==domain||req.headers.host!==domain||req.method!=='GET'||
       req.headers.cookie||req.url!=='/api/revive/session')return res.writeHead(403).end();
    const upstream=forward({host,port:new URL(agent.url).port,agent:false,path:req.url,
      headers:{host:domain,'x-real-ip':host,'x-forwarded-proto':'https','x-revive-proxy':proxySecret}},reply=>{
      res.writeHead(reply.statusCode,{...reply.headers,'x-revive-site':site.id});
      reply.on('error',()=>res.destroy()).pipe(res);
    });
    upstream.on('error',()=>res.destroy()).end();
  });
  const port=await listen(t,front);
  // Trust this ephemeral cert only for this request. No system trust changes.
  const local=(options,cb)=>request({...options,ca:cert,port},cb);
  await assert.rejects(verifyIngress(site,local),/HTTPS verification failed/);
  await auth.login({headers:{}},{setHeader(){}},'setup',{name:'本机店主',key:auth.setupKey,password:randomUUID()});
  assert.equal((await verifyIngress(site,local)).passed,true);
  await assert.rejects(verifyIngress({...site,origin:'https://wrong.example.test'},local),
    {code:'ERR_TLS_CERT_ALTNAME_INVALID'});
});
