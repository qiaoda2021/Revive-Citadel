import { get } from 'node:http';
import { isIP } from 'node:net';
import { extname } from 'node:path';
import { createHash } from 'node:crypto';
import { createPolicy } from '../policy.mjs';
import { frontProxy } from '../standalone/https-origin.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
};
const maxBuffered = 32 * 1024 * 1024;
const failure = { kind: 'failure', reason: 'upstream', status: 502 };
const changed = { kind: 'integrity', reason: 'changed', status: 502 };

// The upstream is selected only by the operator. No URL resolution, arbitrary
// headers, cookie forwarding, redirects, automatic retries or partial delivery.
function verifiedFile(route, host, port, timeoutMs, signal) {
  return new Promise(resolve => {
    const request = get({
      hostname: '127.0.0.1', port, path: route.path, agent: false,
      headers: { Host: host, 'Accept-Encoding': 'identity', Connection: 'close' },
      maxHeaderSize: 16 * 1024, signal
    });
    let done = false;
    const timer = setTimeout(() => finish({kind:'failure', reason:'timeout', status:504}), timeoutMs);
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      request.destroy();
      resolve(result);
    }
    request.on('error', () => finish(failure));
    request.on('upgrade', (_, socket) => { socket.destroy(); finish(failure); });
    request.on('response', upstream => {
      upstream.on('error', () => finish(failure));
      upstream.on('close', () => finish(failure));
      const headers = upstream.headers;
      if (upstream.statusCode !== 200 || headers['content-range'] !== undefined ||
          (headers['content-encoding'] ?? 'identity') !== 'identity') return finish(failure);
      const length = headers['content-length'];
      if (length !== undefined && Number(length) !== route.bytes) return finish(changed);
      const data = Buffer.alloc(route.bytes);
      let offset = 0;
      upstream.on('data', chunk => {
        if (done) return;
        if (offset + chunk.length > data.length) return finish(changed);
        offset += chunk.copy(data, offset);
      });
      upstream.on('end', () => {
        if (done) return;
        if (!upstream.complete) return finish(failure);
        if (offset !== route.bytes || createHash('sha256').update(data).digest('hex') !== route.sha256)
          return finish(changed);
        finish({kind:'passed', reason:null, status:200, data});
      });
    });
  });
}

export function visitor(req, front) {
  front.authenticate(req);
  const fields = req.headersDistinct;
  if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== front.host ||
      req.headers['x-forwarded-proto'] !== 'https' ||
      ['host', 'x-real-ip', 'x-forwarded-proto', 'x-revive-proxy'].some(k => fields[k]?.length !== 1)) return;
  const ip = req.headers['x-real-ip'];
  if (!isIP(ip) || ip.includes('%')) return;
  return isIP(ip) === 6 ? new URL('http://[' + ip + ']').hostname : ip;
}

export function gateway(plan, {upstreamPort, proxySecret, timeoutMs}, log) {
  const front = frontProxy(plan.site.origin, proxySecret);
  const routes = new Map(plan.routes.map(route => [route.path, route]));
  const policy = createPolicy();
  let reserved = 0;
  return async function serve(req, res) {
    const peer = visitor(req, front);
    const route = peer && routes.get(req.url);
    const path = route?.path ?? null;
    const headers = req.headers;
    let refusal;
    if (!peer) refusal = ['host', 403];
    else if (req.method !== 'GET') refusal = ['method', 405];
    else if (!route) refusal = ['path', 404];
    else if (['transfer-encoding','expect','upgrade','range','trailer'].some(k => k in headers) ||
             (headers['content-length'] ?? '0') !== '0') refusal = ['format', 400];

    const slot = policy.admit(peer ?? 'untrusted', refusal ? 'invalid' : 'asset');
    function reject(kind, reason, status, retry) {
      log.add(kind, reason, status, path);
      if (retry) res.setHeader('Retry-After', String(retry));
      if (status === 405) res.setHeader('Allow', 'GET');
      res.writeHead(status, { 'Content-Type':'text/plain; charset=utf-8' });
      res.end(status >= 500 ? '页面暂时不可用。' : '此请求未通过访问检查。');
    }
    if (slot.status) return reject('limited', slot.status === 429 ? 'rate' : 'busy', slot.status, slot.retry);
    if (refusal) {
      slot.finish(refusal[1], 'request');
      return reject('request', ...refusal);
    }
    if (reserved + route.bytes > maxBuffered) {
      slot.finish(503, 'busy');
      return reject('limited', 'busy', 503, 1);
    }

    // Hold the reservation while a slow client is still draining a good file.
    reserved += route.bytes;
    const abort = new AbortController();
    let result;
    res.once('close', () => {
      reserved -= route.bytes;
      abort.abort();
      if (!result || !res.writableFinished) return slot.finish(0);
      const {kind, reason, status} = result;
      slot.finish(status, kind === 'integrity' ? 'egress' : 'upstream');
      log.add(kind, reason, status, path);
    });
    result = await verifiedFile(route, front.host, upstreamPort, timeoutMs, abort.signal);
    if (res.destroyed) return;
    const mime = path === '/' ? types['.html'] : types[extname(path).toLowerCase()];
    res.writeHead(result.status, {
      'Content-Type': result.data ? mime : 'text/plain; charset=utf-8',
      'Referrer-Policy': 'no-referrer'
    });
    res.end(result.data ?? '页面暂时不可用。');
  };
}
