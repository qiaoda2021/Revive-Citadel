// Offline replay accepts only a redacted numeric schema, not URLs or request bodies.
(function(root){
'use strict';
function run(events){
 const guard=ReviveTraffic.guard();
 if(!Array.isArray(events)||events.length<1||events.length>120)throw TypeError('Expected 1..120 records');
 return Array.from(events,e=>{
  if(!e||typeof e!=='object'||Object.keys(e).sort().join()!=='account,at,network,route,session,type'||
     !['account','at','network','route','session'].every(k=>Number.isSafeInteger(e[k])&&e[k]>=0&&e[k]<=(k==='at'?3600:999))||
     (!e.account&&!e.network&&!e.session))throw TypeError('Invalid event');
  const key=i=>i?'k'+i:undefined;
  const decision=guard.decide({type:e.type,route:'r'+e.route,session:key(e.session),account:key(e.account),network:key(e.network)},e.at*1000);
  return {at:e.at,type:e.type,...decision};
 });
}
function sample(k){
 const row=(at,type,route,account=1,session=1,network=1)=>({at,type,route,account,session,network});
 const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
 switch(k){
  case 'clean':return seq(10,i=>row(i*6,'read',i%4));
  case 'burst':return seq(28,i=>row(i,'read',1));
  case 'spread':return seq(9,i=>row(i*3,i<2?'read':'missing',i));
  case 'shared':return [...seq(4,i=>row(i*3,'ownership',3,1,i+1,i+1)),row(12,'read',3,2,8,4),row(15,'read',3,1,9,5)];
  case 'mixed':return [row(0,'read',1),row(3,'missing',2),row(7,'bait',3),row(10,'denied',4),row(13,'read',1),row(16,'read',1,2,2,1),row(46,'read',1)];
  case 'wide':return seq(20,i=>row(i,'missing',i%7,0,i+1,i+1));
  default:throw TypeError('Unknown scenario');
 }
}
root.ReviveReplay=Object.freeze({run,sample});
})(globalThis);
