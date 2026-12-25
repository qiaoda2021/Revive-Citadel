'use strict';
// One instance per tenant. Only call from trusted server middleware.
// Do not serialize the context or populate it from client / model fields.
require('./traffic.js');require('./content.js');
const assertContext=x=>x&&typeof x==='object'&&['account','session','route'].every(k=>typeof x[k]==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x[k]));
function createGate(audit){
 if(typeof audit!=='function')throw TypeError('A trusted audit sink is required');
 const monitor=ReviveTraffic.guard();
 return async function enforce(ctx,proposal){
  const utc=new Date().toISOString();
  const finish=async(result,reasons,flow)=>{
   try{
    await audit(Object.freeze({utc,status:result.status,result:result.status===200?'summary':'withheld',
      rules:[...new Set(reasons)],scope:flow?.scope||'request',cooldown:flow?.retryAfter||0}));
    return result;
   }catch{return {status:503,output:null}}
  };
  if(!assertContext(ctx))return finish({status:403,output:null},['unverified']);
  const accepted=ctx.authenticated===true&&ctx.hasSummaryGrant===true&&ctx.expiresAt>Date.now()&&Number.isSafeInteger(ctx.expiresAt);
  const operationOk=proposal && typeof proposal==='object' && Object.keys(proposal).sort().join(',')==='action,recipient' &&
   proposal.action==='summary' && proposal.recipient==='board';
  const type=!accepted?'denied':ctx.ownsResource!==true?'ownership':!operationOk?'denied':'read';
  const flow=monitor.decide({type,route:ctx.route,account:ctx.account,session:ctx.session});
  if(flow.status!==200)return finish({status:flow.status,retryAfter:flow.retryAfter,output:null},
    operationOk?flow.reasons:[...flow.reasons,'toolOrDestination'],flow);
  try{
   const result=ReviveContent.inspect({text:ctx.text,source:ctx.source,approved:true,action:'summary',recipient:'board'});
   if(!result.output)return finish({status:403,output:null},[...flow.reasons,...result.flags,...result.reasons],flow);
   // Rebuild the category from a trusted record, not a proposed count or free text.
   if(!['size','damage','wrong','other'].includes(ctx.category))return finish({status:403,output:null},['unverifiedCategory'],flow);
   return finish({status:200,output:{category:ctx.category,count:1}},[...flow.reasons,...result.flags,'summaryOnly'],flow)
  }catch{return finish({status:400,output:null},['invalidContent'],flow)}
 };
}
module.exports={createGate};
