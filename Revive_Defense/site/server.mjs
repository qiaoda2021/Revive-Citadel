import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { normalize, SiteError } from '../onboarding/sites/contract.mjs';
import { gateway } from './gateway.mjs';
import { dynamicGateway } from './dynamic.mjs';
import { records } from './records.mjs';

const loopback = '127.0.0.1';
const validPort = n => Number.isInteger(n) && n > 0 && n <= 65535;
const assets = [
  ['/revive', 'index.html', 'text/html'],
  ['/revive/app.js', 'app.js', 'text/javascript'],
  ['/revive/app.css', 'app.css', 'text/css']
];

function consoleHandler(plan, mode, accessCode, log) {
  const pages = new Map(assets.map(([path, file, mime]) => [
    path, {mime, data: readFileSync(new URL('./console/' + file, import.meta.url))}
  ]));
  const expected = Buffer.from('Bearer ' + accessCode);
  return (req, res) => {
    const host = loopback + ':' + req.socket.localPort;
    const deny = status => res.writeHead(status).end();
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.headersDistinct.host?.length !== 1 || req.headers.host !== host ||
        (req.headers.origin !== undefined && req.headers.origin !== 'http://' + host)) return deny(403);
    if (req.method !== 'GET' || ['expect','upgrade','transfer-encoding'].some(k => k in req.headers) ||
        (req.headers['content-length'] ?? '0') !== '0') return deny(400);
    const page = pages.get(req.url);
    if (page) return res.writeHead(200, {'Content-Type':page.mime + '; charset=utf-8'}).end(page.data);
    const match = /^\/api\/revive\/site\?hours=(6|24)$/.exec(req.url);
    if (!match) return deny(404);
    if ((req.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') return deny(403);
    const header = Buffer.from(req.headers.authorization ?? '');
    if (req.headersDistinct.authorization?.length !== 1 || header.length !== expected.length ||
        !timingSafeEqual(header, expected)) return deny(401);
    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify({
      site: plan.site, kind: plan.kind, mode, routes: plan.routes.length, ...log.read(Number(match[1]))
    }));
  };
}

function serverFor(handler, maxConnections) {
  const serve = async (req, res) => {
    req.on('error', () => res.destroy());
    res.on('error', () => res.destroy());
    res.setHeader('Connection', 'close');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      await handler(req, res);
    } catch {
      if (!res.headersSent && !res.destroyed) res.writeHead(500).end();
      else res.destroy();
    }
  };
  const server = createServer({
    maxHeaderSize: 16384, headersTimeout: 5000, requestTimeout: 10000, connectionsCheckingInterval: 1000
  }, serve);
  // Reject Expect before sending 100. Bound overall header size without
  // silently discarding duplicates at the default field-count cutoff.
  server.on('checkContinue', serve);
  server.on('checkExpectation', serve);
  server.maxHeadersCount = 0;
  server.maxRequestsPerSocket = 1;
  server.maxConnections = maxConnections;
  server.setTimeout(20000);
  return server;
}

export async function startSite({
  manifest, dynamic, upstreamPort, proxySecret, port = 0, consolePort = 0, timeoutMs = 5000, mode = 'local'
}) {
  const plan = normalize(manifest);
  if ((plan.kind === 'node') !== (dynamic !== undefined))
    throw new SiteError('动态站点须显式提供独立的身份和页面配置，静态清单不能启用动态模式。');
  if (!validPort(upstreamPort) || ![port,consolePort].every(n => n === 0 || validPort(n)) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 15000 ||
      !['trial','local'].includes(mode)) throw new SiteError('请检查上游、入口、控制台端口及超时。');
  const accessCode = randomBytes(32).toString('base64url');
  if (accessCode === proxySecret) throw new SiteError('需要独立的前置密钥。');
  const log = records(plan.kind);
  const handler = plan.kind === 'node' ? dynamicGateway : gateway;
  const ingress = serverFor(handler(plan, {upstreamPort, proxySecret, timeoutMs, dynamic}, log), 128);
  const owner = serverFor(consoleHandler(plan, mode, accessCode, log), 16);
  const close = async () => {
    await Promise.all([ingress, owner].map(server => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    })));
  };
  try {
    for (const [server, requested] of [[owner, consolePort], [ingress, port]]) {
      server.listen(requested, loopback);
      await once(server, 'listening');
      if (server.address().port === upstreamPort) throw new SiteError('上游端口必须独立。');
    }
  } catch (error) {
    await close();
    throw error;
  }
  return {port: ingress.address().port, consolePort: owner.address().port, accessCode, close};
}
