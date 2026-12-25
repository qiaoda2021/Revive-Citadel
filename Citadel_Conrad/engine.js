// Pure, bounded local model. No fetched content or executable user input.
const DNA=(()=>{
 const spec=[
  {id:'order',good:'owner',evidence:'ORD-01'},
  {id:'price',good:'snapshot',evidence:'PRC-02'},
  {id:'saved',good:'scope',evidence:'FAV-03'}
 ];
 const rules=[
  ['closed','shared','owner'],
  ['snapshot','reprice','frozen'],
  ['global','scope','none']
 ];
 const fn={
  owner:(o,id)=>o.member===id?o.code:null,shared:o=>o.code,closed:()=>null,
  snapshot:(o,v)=>[o.total,v],reprice:(o,v)=>[v,v],frozen:o=>[o.total,o.total],
  scope:(favorites,id)=>favorites[id]||[],global:f=>Object.values(f).flat(),none:()=>[]
 };
 function run(index,policy,version=1){
  if(!Number.isInteger(index)||!rules[index]?.includes(policy)||!Number.isInteger(version)||version<1||version>999)throw Error('Invalid test input');
  const f=fn[policy],a='a'+version,b='b'+version,code='R'+(100+version),item='camp-'+version;
  const order={code,member:a,total:329+version-1};
  const next=order.total+50;
  const saved={[a]:[item],[b]:['lamp']};
  const cases=[
   ()=>[f(order,a)===code,f(order,b)===null,f({...order,member:b},b)===code],
   ()=>[f(order,next)[1]===next,f(order,next)[0]===order.total,f(order,next-80)[0]===order.total],
   ()=>[f(saved,a).includes(item),!f(saved,b).includes(item),f(saved,b).includes('lamp')]
  ][index]();
  return {id:spec[index].id,policy,version,cases,ok:cases.every(Boolean)}
 }
 function validate(rows){
  if(!Array.isArray(rows))return [];
  const good=[];
  for(const r of rows.slice(-100)){
   try{const i=spec.findIndex(x=>x.id===r.id);const check=run(i,r.policy,r.version);if(check.ok&&r.approved===true&&!good.some(q=>q.id===r.id&&q.version===r.version))good.push({...check,approved:true})}catch{}
  }
  return good
 }
 return {run,validate,rules,spec}
})();
if(typeof module!=='undefined')module.exports=DNA;
