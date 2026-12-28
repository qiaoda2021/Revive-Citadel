import {decide,normalize,SiteError,routePath,METHODS,ROLES} from './contract.mjs';
import pages from './samples/pages.json' with {type:'json'};
import node from './samples/node.json' with {type:'json'};

const examples=[normalize(pages),normalize(node)];
const audience={public:'公开',member:'仅会员',owner:'仅站主'};
const key=r=>r.method+' '+r.path;
const describe=r=>!r?'未声明':r.sha256?r.bytes+' 字节 · '+r.sha256:audience[r.access];

function compare(before,after){
  if(before.kind!==after.kind||before.site.id!==after.site.id||before.site.origin!==after.site.origin)
    throw new SiteError('只能比较编号、来源和网站类型均相同的两份清单。');
  const a=new Map(before.routes.map(r=>[key(r),r]));
  const b=new Map(after.routes.map(r=>[key(r),r]));
  const changes=[];
  for(const label of new Set([...a.keys(),...b.keys()])){
    const previous=describe(a.get(label)),current=describe(b.get(label));
    if(previous!==current)changes.push({label,before:previous,after:current});
  }
  return changes;
}

function rehearse(manifest){
  const {routes}=manifest;
  const rules=[];
  let checks=0;
  const expect=(request,allowed)=>{
    checks++;
    return decide(manifest,request).allowed===allowed;
  };
  // Test the complete role matrix, including positive cases. A policy that
  // denies everything must not look like a successful rehearsal.
  const matrix={public:[true,true,true],member:[false,true,false],owner:[false,false,true]};
  const roleNames=['访客','会员','站主'];
  for(const [i,role] of ROLES.entries()){
    let permitted=0,passed=true;
    for(const {method,path,access} of routes){
      const allowed=matrix[access][i];
      if(allowed)permitted++;
      if(!expect({method,path,role},allowed))passed=false;
    }
    rules.push({title:roleNames[i]+'可见范围',passed,
      detail:passed?'允许 '+permitted+' 条，拒绝 '+(routes.length-permitted)+' 条。':'与声明的角色范围不符。'});
  }
  let closed=true;
  for(const {method,path} of routes){
    for(const role of ROLES){
      if(!expect({method:'OPTIONS',path,role},false))closed=false;
      if(!expect({method,path:path+'?extra=1',role},false))closed=false;
    }
    if(!expect({method,path,role:'unknown'},false))closed=false;
  }
  rules.push({title:'未声明的请求',passed:closed,
    detail:closed?'额外参数、未声明的方法和未知身份均被拒绝。':'有未声明的请求被放行。'});
  return {rules,checks};
}

// No file lookup, DNS, browser navigation or live middleware installation.
// Baselines are supplied explicitly. A manifest is not proof of ownership.
export function siteAction(input){
  const fail=()=>{throw new SiteError('请选择受支持的清单操作与参数。')};
  if(!input||typeof input!=='object'||Array.isArray(input))fail();
  const {action}=input;
  const names=action==='samples'?['action']:action==='check'?['action','manifest','baseline']:
    action==='trial'?['action','manifest','method','path','role']:[];
  if(!names.length||Object.keys(input).some(k=>!names.includes(k)))fail();
  if(action==='samples')return {samples:structuredClone(examples)};
  const manifest=normalize(input.manifest);
  if(action==='trial'){
    const {method,path,role}=input;
    if(!ROLES.includes(role)||!routePath(path)||!METHODS.includes(method))fail();
    return decide(manifest,{method,path,role});
  }
  const changes=Object.hasOwn(input,'baseline')?compare(normalize(input.baseline),manifest):[];
  return {manifest,...rehearse(manifest),changes};
}
