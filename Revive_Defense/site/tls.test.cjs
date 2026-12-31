'use strict';
// Local HTTPS front fixture only. Neither install a certificate nor contact
// the manifest domain. Node verifies this single test CA and hostname.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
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

test('临时 HTTPS 前置连接本机代理，核对原页面、拒绝、记录与回切', async t => {
  const {isolated} = await import('../staging/run.mjs');
  const {startSite} = await import('./server.mjs');
  const tls = isolated(dir => {
    const exe = process.platform === 'win32' ? require('../staging/windows-openssl.cjs')() : 'openssl';
    const file = join(dir,'front.key');
    const cert = execFileSync(exe,['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
      '-nodes','-days','1','-keyout',file,'-subj','/CN=' + name,'-addext','subjectAltName=DNS:' + name],
      {cwd:dir,windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']});
    return {cert,key:readFileSync(file)};
  });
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
