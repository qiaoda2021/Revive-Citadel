// Synthetic dispatch only. Never bind a socket, read credentials or take a
// target URL. The mock store also checks permissions in both versions.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createServer} from 'node:http';
import {createHistogram,performance} from 'node:perf_hooks';
import {protect} from '../defend.mjs';

const attempts=1_000_000;
const actors=[{id:1,role:'owner'},null,{id:1,role:'owner'},{id:2,role:'member'}];
const resources=['state?hours=6','report?hours=24','ai-settings'];
const origin='https://owner.example.test';
const host=new URL(origin).host;
const headers={host,'x-real-ip':'192.0.2.1','x-forwarded-proto':'https'};
const headersDistinct=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k,[v]]));
const socket={remoteAddress:'127.0.0.1'};
const latency=createHistogram();

class Reply extends EventEmitter {
  writeHead(code){this.statusCode=code}
  end(){this.emit('finish')}
}

let now=0,user,allowed=0,forwardedOwners=0,forwardedOthers=0;
const server=createServer((req,res)=>{
  if(user?.role==='owner')forwardedOwners++;
  else forwardedOthers++;
  res.writeHead(!user?401:user.role==='owner'?200:403);
  res.end();
});
const control=protect({server,auth:{current:()=>user}},{origin,now:()=>now});
const [dispatch]=server.listeners('request');
try{
  for(let i=0;i<attempts;i++){
    // Independent cases, not a load test. Keep quotas and cooldowns out
    // of the authorization measurement, and vary the role on the same peer.
    now+=31000;
    user=actors[i%4];
    const expected=user==null?401:user.role==='owner'?200:403;
    if(expected===200)allowed++;
    const req={method:Math.floor(i/4)%2?'GET':'HEAD',url:'/api/revive/'+resources[i%3],
      socket,headers,headersDistinct};
    const res=new Reply();
    const start=performance.now();
    await dispatch(req,res);
    latency.record(Math.max(1,Math.round((performance.now()-start)*1e6)));
    assert.equal(res.statusCode,expected);
  }
  const {active,totals}=control.snapshot();
  assert.equal(active,0);
  assert.equal(totals.received,attempts);
  assert.equal(totals.blocked,0);
  assert.equal(forwardedOwners,allowed);
  console.log(JSON.stringify({attempts,expectedOwnerReads:allowed,forwardedOwners,
    denied:attempts-allowed,forwardedOthers,deniedBeforeStore:attempts-allowed-forwardedOthers,
    mismatchedStatus:0,dispatchMicroseconds:{p50:latency.percentile(50)/1000,
      p95:latency.percentile(95)/1000,p99:latency.percentile(99)/1000}}));
}finally{
  server.emit('close');
}
