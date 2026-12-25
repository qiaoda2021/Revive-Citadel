'use strict';
// Integration example, not an authenticated server. Local input only, no I/O on import.
// The AI proposes a task, field names and destination. It never provides grants or data.
// The caller constructs context from a trusted test fixture, NOT from AI/client input.
require('./gateway.js');
const evaluate=globalThis.SiteGate.evaluate;
const reject=()=>evaluate(null);
function project(requestJSON,context){
 try{
  if(typeof requestJSON!=='string'||requestJSON.length>1024||!context)return reject();
  const r=JSON.parse(requestJSON);
  if(!r||Array.isArray(r)||typeof r!=='object'||Object.keys(r).sort().join('|')!=='fields|purpose|target')return reject();
  const input={
   purpose:r.purpose,fields:r.fields,target:r.target,
   engine:context.engine,serverEnforced:context.policyAvailable,
   approved:context.approvedTask===r.purpose
  };
  if(r.purpose==='returns')input.counts=context.aggregate;
  return evaluate(input);
 }catch{return reject()}
}
module.exports={project};
if(require.main===module){
 const fixture={engine:'local',policyAvailable:true,approvedTask:'returns',aggregate:{size:3,damage:2,wrong:1,other:0}};
 const sample={purpose:'returns',fields:['reason','count','name','contact','note','secret'],target:'board'};
 // Fixed toy inputs. Do not connect this demonstration to a real site.
 const result=project(JSON.stringify(sample),fixture);
 console.log(JSON.stringify({mode:'Synthetic only',aiCanRead:result.payload,boardReceives:result.delivered,ownerDecision:{read:result.read,omitted:result.removed}},null,2));
}
