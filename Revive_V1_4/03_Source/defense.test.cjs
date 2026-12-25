'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
require('./traffic.js');require('./replay.js');
const {sample,run}=ReviveReplay;
test('Replay: correlated events, shared address, expiration and no cross-run state',()=>{
 const data=run(sample('mixed'));
 assert.deepEqual(data.map(e=>e.status),[200,404,404,429,429,200,200]);
 assert.equal(data[3].retryAfter,30);assert.equal(data[4].retryAfter,27);
 assert.deepEqual(data,run(sample('mixed')));
 assert.equal(data[3].scope,'account');assert.ok(data[3].reasons.includes('correlation'));
});
test('Normal reads pass; high request volume is throttled; route failures are distinct',()=>{
 assert.ok(run(sample('clean')).every(r=>r.action==='allow'));
 assert.equal(run(sample('burst')).filter(e=>e.status===429).length,5);
 assert.equal(run(sample('spread'))[5].reasons.at(-1),'spread');
});
test('Ownership always enforced. Changing session retains account correlation',()=>{
 const r=run(sample('shared'));assert.deepEqual(r.map(e=>e.status),[403,403,429,429,200,429]);assert.ok(r[2].reasons.includes('ownership'));
});
test('Distributed anomalies produce a site alert without a blanket lockout',()=>{
 const rows=sample('wide');rows.push({at:21,type:'read',account:1,route:5,network:21,session:21});
 const d=run(rows).at(-1);assert.equal(d.status,200);assert.equal(d.scope,'site');assert.equal(d.action,'watch');assert.deepEqual(d.reasons,['distributed']);
});
test('Ordinary route variety cannot turn one repeated failing route into a sweep',()=>{
 const rows=sample('spread').slice(0,6);for(let i=2;i<rows.length;i++)rows[i].route=9;
 acheck(run(rows).at(-1));
 function acheck(d){assert.equal(d.failedBreadth,1);assert.equal(d.status,404)}
});
test('Invalid traffic never consumes normal network quota',()=>{
 const g=ReviveTraffic.guard();
 for(let i=0;i<120;i++)g.decide({network:'shared',route:'A',type:'missing'},i);
 assert.equal(g.decide({network:'shared',route:'A',type:'read'},122).status,200);
});
test('A lone denial expires after one minute and unknown fields are rejected',()=>{
 const [r]=sample('mixed');const rows=[{...r,type:'denied'},{...r,at:60}];assert.equal(run(rows)[1].rejects,0);
 for(const a of [[],[...rows,r],Array(121).fill(r),[{...r,type:'untrusted'}],[{...r,account:'name'}],[{...r,url:'invalid'}],[{...r,session:0,network:0,account:0}]])assert.throws(()=>run(a));
});
test('Network errors alone do not disrupt another normal read; capacity resets',()=>{
 const g=ReviveTraffic.guard(),a={network:'A',route:'one',type:'missing'};
 for(let i=0;i<13;i++)assert.equal(g.decide(a,0).status,404);
 assert.equal(g.decide(a,0).status,429);assert.equal(g.decide({...a,type:'read'},1).status,200);
 assert.equal(g.decide(a,30000).status,404);
});
test('HTTP guard in-process: GET/HEAD, allowlist, decoy, method, no raw request detail in logs',async()=>{
 const worker=await import('../01_Prototype/worker.mjs');
 const log=[],save=console.info;
 try{
  console.info=s=>log.push(JSON.parse(s));
  const call=(p,m='GET')=>worker.serve({url:'https://example.invalid/'+p,method:m},'demo');
  const r=call('');assert.equal(r.status,200);assert.equal(r.headers.get('x-revive-guard'),'1.4');
  assert.match(r.headers.get('content-security-policy'),/script-src 'sha256-/);
  const html=fs.readFileSync(path.join(__dirname,'../01_Prototype/Revive.html'),'utf8').replace(/\r\n?/g,'\n');
  const fixture=fs.readFileSync(path.join(__dirname,'directory-data.js'),'utf8').trim();
  const shell=await r.text();
  assert.equal(shell===html.replace(fixture,'globalThis.ReviveDirectory=[];').replace("connect-src 'none'","connect-src 'self'"),true);
  assert.ok(!shell.includes('"id":"U1001"'));
  assert.equal(await call('', 'HEAD').text(),'');assert.equal(call('favicon.ico').status,204);
  assert.equal(call('robots.txt').status,200);assert.equal(call('','POST').status,405);
  assert.equal(call('PRIVATE_MARKER').status,404);assert.equal(call('__revive_decoy__').status,404);
  assert.ok(log.some(e=>e.reason.includes('decoy')));assert.ok(!JSON.stringify(log).includes('PRIVATE_MARKER'));
 }finally{console.info=save}
});
test('HTTP guard in-process: trusted network quota, Retry-After and separate network',async()=>{
 const worker=await import('../01_Prototype/worker.mjs');
 const req={url:'https://example.invalid/',method:'GET',cf:{},headers:new Headers({'CF-Connecting-IP':'192.0.2.10'})};
 const call=()=>worker.default.fetch(req);
 for(let i=0;i<99;i++)assert.equal(call().status,200);
 const r=call();assert.equal(r.status,429);assert.ok(Number(r.headers.get('retry-after'))>0);
 req.headers.set('CF-Connecting-IP','192.0.2.11');assert.equal(call().status,200);
});
