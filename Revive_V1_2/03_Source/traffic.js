// Trusted ingress facts only. Never accept an identity, route classification,
// result, or timestamp directly from a visitor. One instance per site.
(function(root){
'use strict';
const types=Object.freeze({read:200,missing:404,denied:403,ownership:403,bait:404,method:405});
const signals=Object.freeze({missing:'missing',denied:'policy',ownership:'owner',bait:'decoy',method:'verb'});
const id=v=>typeof v==='string'&&v.length>0&&v.length<=96&&/^[a-zA-Z0-9:._-]+$/.test(v);
const windowMs=60_000, limit=2048;
function guard(){
 const states=new Map();
 let last=0,sweep=0;
 function decide(evt,now=Date.now()){
  if(!evt||typeof evt.type!=='string'||!Object.hasOwn(types,evt.type)||!id(evt.route)||!Number.isSafeInteger(now)||now<last||
     ['account','session','network'].some(key=>evt[key]!==undefined&&!id(evt[key])))throw new TypeError('Invalid observation');
  last=now;
  if(now>=sweep){for(const [k,v] of states)if(v.at<=now-windowMs&&v.until<=now)states.delete(k);sweep=now+15000}
  const status=types[evt.type], bad=status!==200;
  let best,score=-1;
  for(const scope of ['account','session','network','site']){
   if(scope!=='site'&&!evt[scope])continue;
   const key=scope+':'+(scope==='site'?'all':evt[scope]);
   const st=states.get(key)||{rows:[],until:0,why:''};
   const site=scope==='site', net=scope==='network';
   if(st.until && st.until<=now){st.rows=[];st.until=0;st.why=''}
   const rows=st.rows=st.rows.filter(r=>r.at>now-windowMs);
   rows.push({at:now,route:evt.route,bad,type:evt.type});
   if(rows.length>128)rows.shift();
   const hits=rows.length, rejects=rows.reduce((n,r)=>n+Number(r.bad),0);
   const breadth=new Set(rows.map(r=>r.route)).size;
   const failedBreadth=new Set(rows.filter(r=>r.bad).map(r=>r.route)).size;
   const owners=rows.reduce((n,r)=>n+Number(r.type==='ownership'),0);
   const risk=evt.type==='bait'||rows.some(r=>r.type==='bait');
   // Network-wide limits are deliberately coarse. A shared address is not a user.
   // A site-wide spike only raises an alert; never let one sender lock the whole site.
   let reason='';
   if(site){
    if(rejects>=18&&failedBreadth>=6)reason='distributed';
   }else if(net){
    if(!bad&&hits-rejects>=100)reason='volume';
    else if(rejects>=14&&bad)reason='rejections';
   }else{
    if(owners>=3)reason='ownership';
    else if(risk&&rejects>=3)reason='correlation';
    else if(failedBreadth>=4&&rejects>=4)reason='spread';
    else if(rejects>=6)reason='rejections';
    else if(hits>=24)reason='volume';
   }
   if(st.until<=now && reason && !site){
    st.until=now+30_000;st.why=reason;
   }
   // A network rejection burst only throttles already invalid requests, not other readers.
   const held=st.until>now&&(!net||bad||st.why==='volume');
   const watch=site?!!reason:(!net&&(rejects>=2||hits>=16))||risk;
   const rank=held?4:site&&watch?3:watch?2:1;
   if(rank>score){
    let reasons=bad?[signals[evt.type]]:[];
    if(held)reasons.push(st.why);else if(watch)reasons.push(reason||(risk?'decoy':rejects>=2?'repeat':'pace'));
    best={scope,failedBreadth,action:held?'limit':bad?'deny':watch?'watch':'allow',
     status:held?429:status,reasons:[...new Set(reasons)],hits,rejects,breadth,
     retryAfter:held?Math.ceil((st.until-now)/1000):0};
    score=rank;
   }
   st.at=now;states.delete(key);states.set(key,st);
   if(states.size>limit)states.delete(states.keys().next().value);
  }
  return best;
 }
 return Object.freeze({decide});
}
root.ReviveTraffic=Object.freeze({guard});
})(globalThis);

