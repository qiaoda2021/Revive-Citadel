import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer, request} from 'node:http';
import {buffer} from 'node:stream/consumers';
import {startSite} from './server.mjs';

const local = '127.0.0.1';
const token = () => randomBytes(32).toString('base64url');
const home = revision => '<!doctype html><html lang="zh-CN"><title>本机简报</title><h1>第 ' + revision + ' 期</h1></html>';
const privateNote = 'trial-private-detail';

export async function startDynamicTrial() {
  const {manifest,dynamic} = JSON.parse(readFileSync(new URL('./dynamic.example.json',import.meta.url)));
  const host = new URL(manifest.site.origin).host;
  const proxySecret = token(), csrf = token();
  const member = dynamic.cookieName + '=' + token(), owner = dynamic.cookieName + '=' + token();
  let revision = 1, hits = 0, submissions = 0;

  // The sample site owns its sessions and checks permissions again, even
  // after the proxy has authorized the request. No real account or database.
  const origin = createServer((req,res) => {
    const json = (status,data) => res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
    const role = req.headers.cookie === owner ? 'owner' : req.headers.cookie === member ? 'member' : 'guest';
    if (req.headers.host !== host || req.headers['x-revive-proxy']) return json(403,{});
    if (req.method === 'GET' && req.url === dynamic.identityPath) return json(200,{role});
    hits++;
    if (req.method === 'GET' && req.url === '/') {
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(home(revision));
    }
    if (req.method === 'POST' && req.url === '/publish') {
      submissions++;
      if (role !== 'owner' || req.headers.origin !== manifest.site.origin ||
          req.headers['x-csrf-token'] !== csrf) return json(403,{});
      const expected = Buffer.from(JSON.stringify({revision}));
      if (Number(req.headers['content-length']) !== expected.length) return json(400,{});
      const chunks = [];
      req.on('error', () => res.destroy());
      req.on('data', chunk => chunks.push(chunk));
      req.on('end', () => {
        if (!Buffer.concat(chunks).equals(expected)) return json(409,{});
        json(200,{revision:++revision});
      });
      return;
    }
    if (req.method !== 'GET' || role !== 'member') return json(403,{});
    if (req.url === '/briefing') return json(200,{revision});
    if (req.url === '/preview') return json(409,{detail:privateNote});
    if (req.url === '/updates') return json(200,{revision,internalNote:privateNote});
    json(404,{});
  });
  origin.listen(0,local);
  await once(origin,'listening');
  let app, pending, round = 0;
  async function close() {
    try {
      await app?.close();
    } finally {
      await new Promise(resolve => { origin.close(resolve); origin.closeAllConnections(); });
    }
  }

  async function run() {
    const visitor = '192.0.2.' + (1 + round++ % 254);
    const before = revision, initialHits = hits, initialWrites = submissions;
    async function visit(path, cookie, body) {
      const headers = {
        Host:host, 'X-Real-IP':visitor, 'X-Revive-Proxy':proxySecret, 'X-Forwarded-Proto':'https'
      };
      if (cookie) headers.Cookie = cookie;
      if (body) Object.assign(headers,{
        Origin:manifest.site.origin, 'Content-Type':'application/json',
        'Content-Length':Buffer.byteLength(body), 'X-CSRF-Token':csrf
      });
      const req = request({
        hostname:local, port:app.port, path, method:body ? 'POST' : 'GET',
        headers, agent:false, signal:AbortSignal.timeout(10000)
      });
      const reply = once(req,'response');
      req.end(body);
      const [res] = await reply;
      return {status:res.statusCode, bytes:await buffer(res)};
    }

    const page = await visit('/');
    if (page.status !== 200 || !page.bytes.equals(Buffer.from(home(before)))) throw Error();
    const briefing = await visit('/briefing',member);
    if (briefing.status !== 200 || JSON.parse(briefing.bytes).revision !== before) throw Error();
    const guest = await visit('/briefing');
    const body = JSON.stringify({revision:before});
    const denied = await visit('/publish',member,body);
    if (![401,403].includes(guest.status) || denied.status !== 403 ||
        hits !== initialHits + 2 || submissions !== initialWrites) throw Error();

    const published = await visit('/publish',owner,body);
    if (published.status !== 200 || JSON.parse(published.bytes).revision !== before + 1) throw Error();
    const preview = await visit('/preview',member);
    const updates = await visit('/updates',member);
    if (preview.status < 400 || preview.status >= 500 || preview.bytes.includes(privateNote) ||
        updates.status !== 502 || updates.bytes.includes(privateNote) || revision !== before + 1 ||
        submissions !== initialWrites + 1 || hits !== initialHits + 5) throw Error();
  }
  function exercise() {
    pending ??= run().finally(() => { pending = undefined; });
    return pending;
  }
  try {
    app = await startSite({manifest,dynamic,upstreamPort:origin.address().port,proxySecret,mode:'trial'});
    await exercise();
    return {consolePort:app.consolePort, accessCode:app.accessCode, close, exercise};
  } catch (error) {
    await close();
    throw error;
  }
}
