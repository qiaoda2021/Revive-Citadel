// All limits are local to this process. Only the stricter, temporary profile
// can be enabled. No request may supply policy values or approve a change.
const second = 1000, minute = 60 * second;
const limits = {
  normal: {asset:[48,12], read:[45,8], dashboard:[24,4], write:[16,3], account:[8,0.25], review:[8,1], invalid:[10,1]},
  guarded:{asset:[24,6], read:[24,4], dashboard:[16,3], write:[10,2], account:[5,0.15], review:[5,0.5], invalid:[5,0.5]}
};
const lifetime = 10 * minute;
const probation = 60 * second;
const maxPeers = 4096;
const stale = 3 * minute;
const failureWindow = 30 * second;
const cooldown = 30 * second;

// Lazy refill, with no timer or per-request queue. Keys are never logged.
function consume(bucket, at, [capacity,rate]) {
  bucket.tokens = Math.min(capacity, bucket.tokens + Math.max(0,at-bucket.at)*rate/second);
  bucket.at = at;
  if(bucket.tokens < 1) return Math.ceil((1-bucket.tokens)/rate);
  bucket.tokens--;
  return 0;
}

function replay() {
  // Rehearse ordinary use, overflow and recovery on fresh buckets.
  const checks=[];
  for(const [group,limit] of Object.entries(limits.guarded)){
    const [cap,rate]=limit;
    const bucket={tokens:cap,at:0};
    const ok=cap>=4 && rate>0 && cap<=limits.normal[group][0] && rate<=limits.normal[group][1]
      && Array.from({length:cap},()=>consume(bucket,0,limit)).every(n=>n===0)
      && consume(bucket,0,limit)>0 && consume(bucket,minute,limit)===0;
    checks.push(Object.freeze({group,ok}));
  }
  return Object.freeze(checks);
}

export function createPolicy({now=()=>performance.now(),onEvent}={}){
  const peers=new Map(), events=[];
  let version=1,started=null,draft=null,lastSweep=-Infinity;
  let healthFailures=0,pressure=0,lastPressure=-Infinity;
  let active=0,waiting=0,slow=0,sinkPending=0;
  const totals={received:0,blocked:0,completed:0,aborted:0,serverErrors:0,alerts:0,sinkErrors:0,sinkDropped:0};
  function event(kind,group='system',status=0){
    const item=Object.freeze({at:Date.now(),kind,group,status,version});
    if(events.length===128)events.shift();
    events.push(item);
    if(onEvent){
      if(sinkPending>=16){totals.sinkDropped++;return}
      try {
        const result=onEvent(item);
        if(result && typeof result.then==='function'){
          sinkPending++;
          Promise.resolve(result).catch(()=>{totals.sinkErrors++}).finally(()=>{sinkPending--});
        }
      }
      catch {totals.sinkErrors++}
    }
  }
  function revert(reason){
    started=null; draft=null; version++; healthFailures=0;
    event(reason);
  }
  function tick(){
    const time=now();
    if(started!==null && time-started>=lifetime)revert('expired');
    if(time-lastSweep>=minute){
      for(const [key,peer] of peers)if(!peer.active && time-peer.seen>=stale)peers.delete(key);
      lastSweep=time;
    }
    return time;
  }
  function prepare(){
    const at=tick();
    if(started!==null)throw Error('Protection already raised');
    draft=Object.freeze({base:version,at,profile:'guarded',checks:replay()});
    return draft;
  }
  function approve(plan){
    const at=tick();
    if(!draft || draft!==plan || draft.base!==version || at-draft.at>=minute ||
       !draft.checks.every(check=>check.ok))throw Error('Rehearse the current policy first');
    started=at; healthFailures=0; draft=null; version++;
    event('approved');
    return version;
  }
  function undo(expected){
    tick();
    if(started===null || expected!==version)throw Error('No matching active version');
    revert('manual-rollback');
  }
  function snapshot(){
    const at=tick();
    return {version,profile:started===null?'normal':'guarded',
      remainingMs:started===null?0:Math.ceil(started+lifetime-at),
      active,peers:peers.size,totals:{...totals},events:[...events]};
  }
  function admit(peerId,group,receiving=false){
    if(!Object.hasOwn(limits.normal,group))throw Error('Unsupported request group');
    const time=tick(),profile=started===null?'normal':'guarded';
    const limit=limits[profile][group];
    totals.received++;
    function block(reason,retry,status=429){
      totals.blocked++;
      event(reason,group,status);
      return {status,retry};
    }
    // Reserve room for reads even while uploads are pending. Do not charge
    // account worker slots until a complete body is actually ready to run.
    if(active>=96 || (receiving&&waiting>=48) || (group==='account'&&slow>=4))return block('busy',1,503);
    let peer=peers.get(peerId);
    if(!peer){
      if(peers.size>=maxPeers)return block('capacity',2,503);
      peer={seen:time,active:0,waiting:0,groups:new Map()};
      peers.set(peerId,peer);
    }
    peer.seen=time;
    if(peer.active>=16 || (receiving&&peer.waiting>=8))return block('concurrency',1);
    let bucket=peer.groups.get(group);
    if(!bucket){
      bucket={tokens:limit[0],at:time,until:0,failures:[]};
      peer.groups.set(group,bucket);
    }
    if(bucket.until>time)return block('cooldown',Math.ceil((bucket.until-time)/second));
    const retry=consume(bucket,time,limit);
    if(retry)return block('rate',retry);
    const epoch=version;
    active++; peer.active++;
    if(receiving){waiting++;peer.waiting++}
    else if(group==='account')slow++;
    let finished=false;
    function release(){
      finished=true;
      const end=tick();
      active--;peer.active--;peer.seen=end;
      if(receiving){waiting--;peer.waiting--}
      else if(group==='account')slow--;
      return end;
    }
    function ready(){
      if(finished||!receiving)return;
      if(group==='account'&&slow>=4){
        release();
        return block('busy',1,503);
      }
      waiting--;peer.waiting--;receiving=false;
      if(group==='account')slow++;
    }
    return {ready,finish(status,reason='upstream'){
      if(finished)return;
      const end=release();
      if(status===0){totals.aborted++;return}
      if(reason==='upstream'||reason==='telemetry')totals.completed++;
      else {totals.blocked++;event(reason,reason==='request'?'invalid':group,status)}
      if(status>=500){
        totals.serverErrors++;
        if(end-lastPressure>=failureWindow){lastPressure=end;pressure=0}
        if(++pressure===3){totals.alerts++;event('server-errors',group,status)}
      }
      // Only application failures from this version affect the rollout.
      // Neither user errors nor a disclosure veto may disable safeguards.
      if(epoch===version && started!==null && end-started<probation && reason==='upstream'){
        if(status>=500 && ++healthFailures>=3)revert('health-rollback');
        else if(status<400)healthFailures=0;
      }
      if(reason==='egress'){totals.alerts++;return}
      if(bucket.until>end)return;
      if([401,403,405,408,413,415,431].includes(status) || group==='invalid'){
        bucket.failures=bucket.failures.filter(at=>end-at<failureWindow);
        bucket.failures.push(end);
        if(bucket.failures.length>=5){
          bucket.until=end+cooldown;bucket.failures=[];
          totals.alerts++;event('cooldown-start',group,status);
        }
      }
    }};
  }
  return {admit,control:Object.freeze({prepare,approve,undo,snapshot})};
}
