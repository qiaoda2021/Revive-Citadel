// Offline policy-only fixture. No HTTP, disk state, users or external clients.
// Pass an optional path to an earlier *trusted* policy.mjs for a paired replay.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPolicy} from '../policy.mjs';

const reference=process.argv[2]?
  (await import(pathToFileURL(resolve(process.argv[2])))).createPolicy:null;
const clients=Array.from({length:120},(_,n)=>'fixture-'+n);
const cycle=['read','asset','read','dashboard','read','write','read','asset','read','read'];

function ordinary(make){
  let now=0;
  const {admit,control}=make({now:()=>now});
  const started=performance.now();
  for(let tick=0;tick<600;tick++){
    now=tick*100;
    for(const id of clients){
      admit(id,cycle[tick%cycle.length]).finish(200);
      if(tick%100===0)admit(id,'account').finish(200);
      if(tick%20===0)admit(id,'review').finish(200);
    }
  }
  const elapsed=performance.now()-started;
  const {totals}=control.snapshot();
  assert.equal(totals.received,76320);
  assert.equal(totals.completed,totals.received);
  assert.equal(totals.blocked,0);
  return elapsed;
}

function replay(make,group){
  let now=0,due=0,accepted=0,cooperative=0;
  const {admit}=make({now:()=>now});
  // The same 60s on a simulated clock for all runs. One peer retries
  // without waiting; another respects every retry hint. No traffic is sent.
  for(let i=0;i<960;i++){
    now=i*62.5;
    const lease=admit('over-quota',group);
    if(lease.finish){lease.finish(200);accepted++}
    else assert.equal(lease.status,429);
    if(now>=due){
      const polite=admit('cooperative',group);
      if(polite.finish){polite.finish(200);cooperative++}
      else due=now+1000*polite.retry;
    }
    if(i%16===0)admit('over-quota','read').finish(200);
  }
  now+=31000;
  admit('over-quota',group).finish(200);
  return {attempts:960,accepted,rejected:960-accepted,cooperativeAccepted:cooperative};
}

const versions=reference?{reference,current:createPolicy}:{current:createPolicy};
const timings={},report={};
for(const [label,make] of Object.entries(versions)){
  ordinary(make);
  timings[label]=[];
  report[label]={account:replay(make,'account'),review:replay(make,'review')};
}
for(let round=0;round<11;round++){
  const order=Object.entries(versions);
  for(const [label,make] of round%2?order.reverse():order)timings[label].push(ordinary(make));
}
for(const label of Object.keys(versions)){
  const samples=timings[label].sort((a,b)=>a-b);
  report[label].ordinary={decisions:76320,rejected:0,medianMs:+samples[5].toFixed(2)};
}
console.log(JSON.stringify({node:process.version,platform:process.platform,rounds:11,...report},null,2));
