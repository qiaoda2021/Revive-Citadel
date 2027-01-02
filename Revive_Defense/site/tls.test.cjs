'use strict';
// Local HTTPS front fixture only. Neither install a certificate nor contact
// the manifest domain. Node verifies this single test CA and hostname.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash, randomBytes, X509Certificate} = require('node:crypto');
const {once} = require('node:events');
const {readFileSync} = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const {join} = require('node:path');
const {buffer} = require('node:stream/consumers');

const host = '127.0.0.1';
const sample = name => readFileSync(join(__dirname,'../onboarding/sites/samples',name));
const manifest = JSON.parse(sample('pages.json'));
const name = new URL(manifest.site.origin).hostname;

async function local(t, server) {
  server.listen(0,host);
  await once(server,'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return server.address().port;
}

async function credentials(name) {
  const {isolated} = await import('../staging/run.mjs');
  return isolated(dir => {
    const exe = process.platform === 'win32' ? require('../staging/windows-openssl.cjs')() : 'openssl';
    const file = join(dir,'front.key');
    const cert = execFileSync(exe,['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
      '-nodes','-days','1','-keyout',file,'-subj','/CN=' + name,'-addext','subjectAltName=DNS:' + name],
      {cwd:dir,windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']});
    return {cert,key:readFileSync(file)};
  });
}

test('临时 HTTPS 前置连接本机代理，核对原页面、拒绝、记录与回切', async t => {
  const {startSite} = await import('./server.mjs');
  const tls = await credentials(name);
  const secret = randomBytes(32).toString('base64url');
  const home = sample('public/index.html');
  let html = home, hits = 0;
  const upstreamPort = await local(t,http.createServer((req,res) => {
    hits++;
    if (req.headers.host !== name || req.headers.cookie || req.headers['x-revive-proxy'])
      return res.writeHead(403).end();
    res.end(html);
  }));
  const app = await startSite({manifest, upstreamPort, proxySecret:secret});
  t.after(app.close);
  let attached = true;
  const port = await local(t,https.createServer(tls,(req,res) => {
    const headers = {Host:name};
    if (attached) Object.assign(headers,{
      'X-Real-IP':req.socket.remoteAddress,'X-Revive-Proxy':secret,'X-Forwarded-Proto':'https'
    });
    const proxy = http.get({host,port:attached ? app.port : upstreamPort,headers,path:req.url,agent:false},
      reply => {
        res.writeHead(reply.statusCode,{'Content-Security-Policy':"default-src 'self'"});
        reply.pipe(res);
      });
    proxy.on('error',() => res.writeHead(503).end());
  }));
  async function visit(path) {
    const req = https.get({host,port,path,servername:name,ca:tls.cert,agent:false,
      headers:{Host:name},signal:AbortSignal.timeout(10000)});
    const [res] = await once(req,'response');
    assert.ok(res.socket.authorized);
    assert.equal(res.headers['content-security-policy'],"default-src 'self'");
    return {status:res.statusCode,body:await buffer(res)};
  }
  assert.deepEqual(await visit('/'),{status:200,body:home});
  assert.equal((await visit('/unlisted')).status,404);
  assert.equal(hits,1);
  html = Buffer.alloc(home.length,65);
  const result = await visit('/');
  assert.equal(result.status,502);
  assert.ok(!result.body.equals(html));
  html = home;
  assert.deepEqual(await visit('/'),{status:200,body:home});
  const stats = await fetch('http://' + host + ':' + app.consolePort + '/api/revive/site?hours=24',
    {headers:{authorization:'Bearer ' + app.accessCode}});
  assert.deepEqual((await stats.json()).counts,{passed:2,request:1,integrity:1,limited:0,failure:0});
  attached = false;
  await app.close();
  assert.deepEqual(await visit('/'),{status:200,body:home});
  assert.equal(hits,4);
});

test('Edge HTTPS 会话通过独立代理，拒绝错误角色与来源，动态页面写入一次并回切', async t => {
  const {startSite} = await import('./server.mjs');
  const {chromium} = require('playwright');
  const {manifest,dynamic} = JSON.parse(readFileSync(join(__dirname,'dynamic.example.json')));
  const domain = new URL(manifest.site.origin).hostname;
  const tls = await credentials(domain);
  const spki = new X509Certificate(tls.cert).publicKey.export({type:'spki',format:'der'});
  const pin = createHash('sha256').update(spki).digest('base64');
  const token = () => randomBytes(32).toString('base64url');
  const proxySecret = token(), csrf = token();
  const member = dynamic.cookieName + '=' + token(), owner = dynamic.cookieName + '=' + token();
  let app, attached = true, session = member, revision = 1, writes = 0;
  const upstreamPort = await local(t,http.createServer(async (req,res) => {
    const role = req.headers.cookie === member ? 'member' : req.headers.cookie === owner ? 'owner' : 'guest';
    const json = obj => res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(obj));
    if (req.url === dynamic.identityPath && req.method === 'GET') return json({role});
    if (req.url === '/' && req.method === 'GET')
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<h1>第 ' + revision + ' 期</h1>');
    if (req.url === '/publish' && req.method === 'POST') {
      writes++;
      const data = await buffer(req);
      if (role === 'owner' && req.headers.origin === manifest.site.origin &&
          req.headers['x-csrf-token'] === csrf && data.toString() === '{"revision":1}')
        return json({revision:++revision});
    }
    res.writeHead(403).end();
  }));
  const port = await local(t,https.createServer(tls,(req,res) => {
    if (req.headers.host !== new URL(manifest.site.origin).host) return res.writeHead(403).end();
    // The original website establishes the session outside the protected routes.
    if (req.url === '/login') return res.writeHead(200,{
      'Content-Type':'text/html', 'Set-Cookie':session + '; Secure; HttpOnly; Path=/; SameSite=Strict'
    }).end('<p>Signed in</p>');
    const headers = {Host:req.headers.host};
    for (const key of ['cookie','origin','content-type','content-length','x-csrf-token','sec-fetch-site'])
      if (req.headers[key] !== undefined) headers[key] = req.headers[key];
    if (attached) Object.assign(headers,{
      'X-Real-IP':req.socket.remoteAddress,'X-Revive-Proxy':proxySecret,'X-Forwarded-Proto':'https'
    });
    const proxy = http.request({host,port:attached ? app.port : upstreamPort,method:req.method,
      path:req.url,headers,agent:false,signal:AbortSignal.timeout(10000)},reply => {
      res.writeHead(reply.statusCode,reply.headers);
      reply.pipe(res);
    });
    proxy.on('error',() => res.writeHead(503).end());
    req.pipe(proxy);
  }));
  manifest.site.origin = 'https://' + domain + ':' + port;
  app = await startSite({manifest,dynamic,upstreamPort,proxySecret});
  t.after(app.close);
  const browser = await chromium.launch({channel:'msedge',headless:true,args:[
    '--no-proxy-server','--disable-background-networking','--ignore-certificate-errors-spki-list=' + pin,
    '--host-resolver-rules=MAP ' + domain + ' ' + host + ', MAP * ~NOTFOUND'
  ]});
  t.after(() => browser.close());
  const context = await browser.newContext({serviceWorkers:'block'});
  const {origin} = manifest.site;
  await context.route('**/*',route => {
    const url = new URL(route.request().url());
    return url.origin === origin && ['/','/login','/publish'].includes(url.pathname)
      ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const publish = () => page.evaluate(async csrf => {
    const reply = await fetch('/publish',{method:'POST',body:'{"revision":1}',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrf}});
    return reply.status;
  },csrf);
  await page.goto(origin + '/login');
  const [cookie] = await context.cookies(origin);
  assert.ok(cookie.name === dynamic.cookieName && cookie.httpOnly && cookie.secure && cookie.sameSite === 'Strict');
  assert.equal(await page.evaluate(() => document.cookie),'');
  await page.goto(origin + '/');
  assert.equal(await page.textContent('h1'),'第 1 期');
  assert.equal(await publish(),403);
  assert.equal(writes,0);
  session = owner;
  await page.goto(origin + '/login');
  // A browser always supplies its own Origin. Exercise the other-origin case
  // with a separate client that verifies the same temporary certificate.
  const wrong = https.request({host,port,servername:domain,ca:tls.cert,path:'/publish',method:'POST',
    agent:false,signal:AbortSignal.timeout(5000),headers:{Host:new URL(origin).host,Cookie:owner,
      Origin:'https://other.example.test','Content-Type':'application/json','X-CSRF-Token':csrf}});
  const pending = once(wrong,'response');
  wrong.end('{"revision":1}');
  const [refused] = await pending;
  assert.ok(refused.socket.authorized);
  await buffer(refused);
  assert.equal(refused.statusCode,403);
  assert.equal(writes,0);
  assert.equal(await publish(),200);
  await page.goto(origin + '/');
  assert.equal(await page.textContent('h1'),'第 2 期');
  const stats = await fetch('http://' + host + ':' + app.consolePort + '/api/revive/site?hours=6',
    {headers:{authorization:'Bearer ' + app.accessCode}});
  const report = await stats.json();
  assert.deepEqual(report.latest.map(item => item.reason),['origin','access']);
  attached = false;
  await app.close();
  await page.reload();
  assert.equal(await page.textContent('h1'),'第 2 期');
  assert.equal(writes,1);
});
