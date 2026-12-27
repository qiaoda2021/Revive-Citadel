'use strict';
// Local integration fixture only. Does not read a real certificate, alter
// machine trust, load site credentials or accept a caller-selected upstream.
const {fork,execFileSync}=require('node:child_process');
const {randomBytes,createHash,X509Certificate,randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {readFileSync}=require('node:fs');
const http=require('node:http');
const https=require('node:https');
const {checkServerIdentity}=require('node:tls');
const {join}=require('node:path');
const {chromium}=require('playwright');
const host='127.0.0.1',domain='revive.example.test',exampleIP='192.0.2.20';
const token=()=>randomBytes(32).toString('base64url');
const consolePath='/revive?v=console';

function credentials(isolated,site,ipv4){
  return isolated(dir=>{
    const exe=process.platform==='win32'?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl';
    const file=join(dir,'ephemeral.key');
    const cert=execFileSync(exe,['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
      '-nodes','-days','1','-keyout',file,'-subj','/CN='+site,'-addext','subjectAltName='+(ipv4?'IP:':'DNS:')+site],
      {windowsHide:true,timeout:10000,cwd:dir,stdio:['ignore','pipe','pipe']});
    const spki=new X509Certificate(cert).publicKey.export({type:'spki',format:'der'});
    return {cert,key:readFileSync(file),pin:createHash('sha256').update(spki).digest('base64')};
  });
}

// The original shop owns /revive. Lab-only asset versions let the console
// use the same session without overwriting any merchant page or response.
function consoleAssets(input){
  const asset=file=>input.get('Revive_Defense/console/'+file);
  const html=asset('index.html').toString().replaceAll('/revive/app.css"','/revive/app.css?v=console"')
    .replaceAll('/revive/app.js"','/revive/app.js?v=console"');
  return new Map([[consolePath,['text/html',Buffer.from(html)]],
    ['/revive/app.css?v=console',['text/css',asset('app.css')]],
    ['/revive/app.js?v=console',['text/javascript',asset('app.js')]]]);
}

function closeServer(server){
  if(!server?.listening)return;
  return new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});
}

async function createLab({ipv4=false}={}){
  const {verify,isolated}=await import('./run.mjs');
  const files=verify(join(__dirname,'../..'),true);
  const {workspace}=await import('../../Citadel_Workbench/live/server.mjs');
  const assets=consoleAssets(files);
  // Use the same document and embedded CSP as the public site. No arbitrary files.
  const homepage=readFileSync(join(__dirname,'../../Citadel_Deploy_35/bundle/index.html'));
  const site=ipv4?exampleIP:domain;
  const {cert,key,pin}=credentials(isolated,site,ipv4);
  const proxySecret=token(),secret=token();
  let authority,agentPort,child,exited,shop,browser,owner,localEntry;
  const front=https.createServer({cert,key,minVersion:'TLSv1.2'},(req,res)=>{
    if(!authority||req.headers.host!==authority||req.headersDistinct.host?.length!==1||
       (ipv4?!!req.socket.servername:req.socket.servername!==site)||
       !child?.connected||!agentPort)return res.writeHead(503).end();
    if(req.method==='GET'&&(req.url==='/'||req.url==='/?lang=zh')){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
      return res.end(homepage);
    }
    if(req.method==='GET'&&assets.has(req.url)){
      const [type,bytes]=assets.get(req.url);
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
      return res.end(bytes);
    }
    // No external model or administrative endpoints are needed in this lab.
    const path=req.url.split('?',1)[0];
    if(!['/revive','/revive/app.js','/revive/app.css','/favicon.ico','/api/revive/session',
      '/api/revive/shop','/api/revive/state','/api/revive/setup','/api/revive/login',
      '/api/revive/logout','/api/revive/register','/api/revive/defense'].includes(path))
      return res.writeHead(404).end();
    const headers={host:authority,'x-real-ip':req.socket.remoteAddress,
      'x-forwarded-proto':'https','x-revive-proxy':proxySecret};
    for(const name of ['cookie','content-length','content-type','origin','sec-fetch-site','x-revive-user'])
      if(req.headers[name]!==undefined)headers[name]=req.headers[name];
    const upstream=http.request({host,port:agentPort,method:req.method,path:req.url,headers,
      agent:false,signal:AbortSignal.timeout(10000)},response=>{
      const fields={...response.headers};
      for(const name of ['connection','keep-alive','transfer-encoding'])delete fields[name];
      res.writeHead(response.statusCode,fields);
      response.on('error',()=>res.destroy()).pipe(res);
    });
    upstream.on('error',()=>res.headersSent?res.destroy():res.writeHead(503).end());
    req.on('aborted',()=>upstream.destroy()).pipe(upstream);
  });
  async function close(){
    await browser?.close().catch(()=>{});
    await closeServer(localEntry);
    await closeServer(front);
    if(child?.connected)child.disconnect();
    if(exited){
      const timer=setTimeout(()=>child.kill(),5000).unref();
      try{await exited}finally{clearTimeout(timer)}
    }
    await closeServer(shop);
  }
  try{
    front.listen(0,host);
    await once(front,'listening');
    const port=front.address().port;
    authority=ipv4?site:site+':'+port;
    if(ipv4){
      // Keep the browser origin on default port 443 without binding that port.
      // Only a single test authority is handled. Hand the socket to the local
      // TLS fixture directly, never connect to the address in the request.
      localEntry=http.createServer((req,res)=>res.writeHead(403).end());
      localEntry.on('connect',(req,socket,head)=>{
        if(req.url!==exampleIP+':443'||socket.remoteAddress!==host)return socket.destroy();
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if(head.length)socket.unshift(head);
        front.emit('connection',socket);
      });
      localEntry.listen(0,host);
      await once(localEntry,'listening');
    }
    const origin='https://'+authority;
    const app=workspace({origin,filename:':memory:',interval:0,ai:{}});
    shop=app.server;
    const [handle]=shop.listeners('request');
    shop.off('request',handle);
    shop.on('request',(req,res)=>{
      if(req.headers['x-revive-link']!==secret)return res.writeHead(403).end();
      delete req.headers['x-revive-link'];
      handle.call(shop,req,res).catch(()=>res.destroy());
    });
    shop.listen(0,host);
    await once(shop,'listening');
    child=fork(join(__dirname,'../standalone/agent-process.mjs'),[],{
      stdio:['ignore','ignore','ignore','ipc'],execArgv:[],windowsHide:true,
      env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}
    });
    exited=once(child,'exit');
    const ready=once(child,'message',{signal:AbortSignal.timeout(10000)});
    const options={origin,proxySecret};
    if(ipv4)options.fixedIPv4=site;
    child.send({pair:{port:shop.address().port,secret,cookieName:'__Host-revive'},options});
    const [{url}]=await ready;
    agentPort=Number(new URL(url).port);
    if(!agentPort||url!=='http://'+host+':'+agentPort)throw Error('Unexpected lab endpoint');
    // Verify the local certificate and host with Node before launching Edge.
    await new Promise((resolve,reject)=>{
      https.get({host,port,servername:ipv4?'':site,ca:cert,headers:{host:authority},path:consolePath,
        checkServerIdentity:(_,peer)=>checkServerIdentity(site,peer),
        rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(5000)},res=>{
        if(!res.socket.authorized||res.statusCode!==200)return reject(Error('Local TLS not ready'));
        res.on('end',resolve).on('error',reject).resume();
      }).on('error',reject);
    });
    async function startBrowser(headless){
      // Trust just this per-run public key in the disposable browser process.
      const routing=ipv4?['--proxy-server=http://'+host+':'+localEntry.address().port]:
        ['--no-proxy-server','--host-resolver-rules=MAP '+domain+' '+host];
      browser=await chromium.launch({channel:'msedge',headless,args:[...routing,
        '--ignore-certificate-errors-spki-list='+pin]});
      owner=await browser.newContext({serviceWorkers:'block',viewport:headless?{width:1440,height:940}:null});
      owner.setDefaultTimeout(9000);
      await owner.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      const shopPage=await owner.newPage();
      await shopPage.goto(origin+'/revive#setup');
      await shopPage.fill('#setup [name=key]',app.auth.setupKey);
      await shopPage.fill('#setup [name=name]','本机演练店主');
      await shopPage.fill('#setup [name=password]',randomUUID());
      await shopPage.click('#setup button');
      await shopPage.waitForSelector('[data-a=logout]');
      const consolePage=await owner.newPage();
      await consolePage.goto(origin+consolePath);
      await consolePage.waitForSelector('#report');
      return {owner,shopPage,consolePage,browser};
    }
    return {startBrowser,origin,close};
  }catch(error){await close();throw error}
}
module.exports={createLab};

async function preview(){
  const lab=await createLab();
  try{
    const {browser}=await lab.startBrowser(false);
    console.log('本机 HTTPS 验证 · 一次性虚构店主，第一页为店铺，第二页为只读控制台。关闭整个浏览器退出。');
    await once(browser,'disconnected');
  }finally{await lab.close()}
}
if(require.main===module)preview().catch(()=>{console.error('启动失败，请核对本机验收环境和候选文件。');process.exitCode=1});
