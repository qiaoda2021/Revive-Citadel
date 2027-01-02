import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { normalize } from '../onboarding/sites/contract.mjs';
import { startSite } from './server.mjs';

const token = () => randomBytes(32).toString('base64url');
const local = '127.0.0.1';

// A temporary front for explicit offline checks only. No DNS lookup, requests
// to the declared HTTPS origin or reuse of the live instance's credentials.
function probe(port, manifest, secret, path, visitor = '192.0.2.23') {
  return new Promise((resolve,reject) => {
    const req = get({
      hostname: local, port, path, agent: false, signal: AbortSignal.timeout(10000),
      headers: {
        Host: new URL(manifest.site.origin).host, 'X-Real-IP': visitor,
        'X-Revive-Proxy': secret, 'X-Forwarded-Proto': 'https'
      }
    }, res => {
      res.on('error',reject);
      res.resume();
      res.once('end', () => resolve(res.statusCode));
    });
    req.on('error',reject);
  });
}

export async function preflight(input, upstreamPort, dynamic) {
  const manifest = normalize(input);
  const proxySecret = token();
  const app = await startSite({manifest, dynamic, upstreamPort, proxySecret});
  try {
    const failures = [];
    // Do not exercise protected routes or submit data to an operator's origin.
    const checks = manifest.routes.filter(r => r.method === 'GET' && r.access === 'public');
    for (const [index,route] of checks.entries()) {
      // The dynamic read bucket initially allows 45 entries and refills at 8/s.
      if (dynamic && index >= 45) await pause(150);
      const status = await probe(app.port, manifest, proxySecret, route.path);
      if (status !== 200) failures.push({path: route.path, status});
    }
    return {checked:checks.length, failures};
  } finally {
    await app.close();
  }
}

export async function startTrial() {
  const sample = name => readFileSync(new URL('../onboarding/sites/samples/' + name, import.meta.url));
  const manifest = normalize(JSON.parse(sample('pages.json')));
  const home = sample('public/index.html');
  const revised = Buffer.from(home);
  revised[0] ^= 1;
  const pages = new Map([
    ['/',home], ['/about.html',sample('public/about.html')], ['/assets/site.css',sample('public/assets/site.css')]
  ]);
  let modified = false, hits = 0;
  const origin = createServer((req,res) => {
    hits++;
    if (!pages.has(req.url)) return res.writeHead(404).end();
    res.end(modified && req.url === '/' ? revised : pages.get(req.url));
  });
  origin.listen(0,local);
  await once(origin,'listening');
  let app;
  const close = async () => {
    await app?.close();
    await new Promise(resolve => { origin.close(resolve); origin.closeAllConnections(); });
  };
  try {
    const proxySecret = token();
    app = await startSite({manifest, upstreamPort:origin.address().port, proxySecret, mode:'trial'});
    let round = 0, pending;
    function exercise() {
      // Each run simulates one new visitor. Keep genuine repeated-visitor
      // throttling enabled and never overlap two changes to the sample.
      pending ??= run().finally(() => { pending = undefined; });
      return pending;
    }
    async function run() {
      const visitor = '192.0.2.' + (1 + round++ % 254);
      const visit = path => probe(app.port, manifest, proxySecret, path, visitor);
      const before = hits;
      if (await visit('/') !== 200 || await visit('/unlisted') !== 404 || hits !== before + 1) throw Error();
      modified = true;
      try {
        if (await visit('/') !== 502) throw Error();
      } finally {
        modified = false;
      }
      if (await visit('/') !== 200 || hits !== before + 3) throw Error();
    }
    await exercise();
    return {consolePort:app.consolePort, accessCode:app.accessCode, close, exercise};
  } catch (error) {
    await close();
    throw error;
  }
}
