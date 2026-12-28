import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BlueprintError,derive,rehearse,samples} from './blueprint.mjs';

const [paper,books]=samples;
const replay=({source,rules})=>rehearse(source,rules);

test('按实体与配置推导不同的规则，字段顺序不影响档案',()=>{
  const a=derive(paper),b=derive(books);
  assert.deepEqual(a.rules.map(r=>r.id),['orders','price','stock','favorites','returns','priceGuard']);
  assert.deepEqual(b.rules.map(r=>r.id),['orders','price','priceGuard']);
  assert.deepEqual(a.source,paper);
  assert.deepEqual(b.source,books);
  assert.deepEqual(a.rules.map(r=>r.required),[true,true,true,true,true,false]);
  const reordered=structuredClone(paper);
  reordered.entities.orders.reverse();
  reordered.entities.products.reverse();
  const plan=derive({...reordered,entities:Object.fromEntries(Object.entries(reordered.entities).reverse())});
  assert.equal(JSON.stringify(plan),JSON.stringify(a));
  plan.source.entities.orders.pop();
  plan.source.site.id='different';
  plan.rules[0].note='仅此副本';
  assert.deepEqual(derive(paper),a);
  assert.deepEqual(derive(books),b);
});

test('纯内存演练只运行已启用项，结论不含站点、备注或样本交易',t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('不应联网')});
  const a=derive(paper,[{id:'orders',note:'  保留草稿  '},{id:'priceGuard',enabled:false}]);
  const b=derive(books);
  assert.equal(a.rules[0].note,'保留草稿');
  assert.equal(a.rules.at(-1).enabled,false);
  const report=replay(a);
  assert.equal(report.ok,true);
  assert.equal(report.checks,12);
  assert.deepEqual(report.results.map(x=>x.id),['orders','price','stock','favorites','returns']);
  assert.doesNotMatch(JSON.stringify(report),/paper|example|保留草稿|10000/);
  assert.equal(replay(b).checks,8);
  assert.equal(replay(derive(paper)).checks,15);
  assert.deepEqual(replay(a),report);
  assert.equal(fetch.mock.callCount(),0);
});

test('降价上限影响规则及边界验证；移除设置就不再生成该项',()=>{
  for(const n of [1,35,99]){
    const plan=derive({...books,settings:{maxPriceDrop:n}});
    assert.match(plan.rules.at(-1).detail,new RegExp(n+'%'));
    const result=replay(plan);
    assert.ok(result.ok);
    assert.match(result.results.at(-1).detail,new RegExp(n+'%'));
    assert.throws(()=>rehearse(books,plan.rules),BlueprintError);
  }
  const base=derive({...books,settings:{}});
  assert.deepEqual(base.rules.map(r=>r.id),['orders','price']);
  assert.equal(replay(base).checks,5);
});

test('缺少业务字段时必需规则不能静默消失，其他场景继续运行',()=>{
  for(const [table,field,failed] of [
    ['orders','uid',['orders']],['orders','id',['orders','returns']],
    ['orders','product',['price']],['orders','cents',['price']],
    ['products','id',['price','stock']],['products','cents',['price','priceGuard']],
    ['favorites','uid',['favorites']],['favorites','product',['favorites']],
    ['returns','order',['returns']],['returns','status',['returns']]
  ]){
    const source=structuredClone(paper);
    source.entities[table]=source.entities[table].filter(k=>k!==field);
    const result=replay(derive(source));
    assert.equal(result.ok,false);
    assert.equal(result.checks,15);
    assert.deepEqual(result.results.filter(r=>!r.passed).map(r=>r.id),failed);
    assert.equal(replay(derive(paper)).ok,true);
  }
});

test('拒绝未知实体、数据行、脚本、地址、任意站点字段及越界设置',()=>{
  const {site,entities}=paper;
  const badSites=[null,{}, {...site,id:'../paper'}, {...site,origin:'http://paper.example.test'},
    {...site,origin:'https://paper.example.test/path'}, {...site,origin:'https://user@paper.example.test'},
    {...site,origin:'https://192.0.2.1',fixedIPv4:'192.0.2.1'}];
  const badTables=[{},[entities],{orders:entities.orders},{...entities,customers:['id']},
    {...entities,orders:['id','id']},{...entities,orders:['id',91]},
    {...entities,orders:['id','email']},{...entities,products:[]},
    {...entities,returns:[{order:1,status:'requested'}]}, {...entities,orders:new Array(2)}];
  for(const invalid of [null,[],{}, {...paper,path:'C:/store.sqlite'}, {...paper,script:'run()'},
    {...paper,settings:{key:'私有配置'}}, ...badSites.map(site=>({...paper,site})),
    ...badTables.map(entities=>({...paper,entities})),
    ...[-1,0,2.5,100,Infinity,'50',null,true].map(maxPriceDrop=>({...paper,settings:{maxPriceDrop}}))]){
    assert.throws(()=>derive(invalid),e=>e instanceof BlueprintError&&!/私有配置|store\.sqlite/.test(e.message));
  }
});

test('输入错误仅返回固定提示，不拼入原站点、字段值、编辑内容或内部异常',()=>{
  const secret='private-merchant-42';
  const bad={...paper,site:{id:secret,origin:'https://'+secret+'.test/private'}};
  const malformed={...books,entities:{...books.entities,products:[secret]}};
  for(const run of [
    ()=>derive(bad),
    ()=>derive(malformed),
    ()=>derive(books,[{id:secret}]),
    ()=>derive(books,[{id:'orders',note:'<'+secret+'>'}])
  ])assert.throws(run,e=>e instanceof BlueprintError&&e instanceof Error&&
    !e.message.includes(secret)&&!e.cause);
  assert.throws(()=>derive(bad),{message:'请填写有效的站点编号和规范的 HTTPS 域名。'});
});

test('拒绝继承属性、额外属性和读取器，不执行读取器',()=>{
  let reads=0;
  const get=()=>{reads++;return 'id'};
  const list=Object.defineProperty(['id'],'0',{get});
  for(const source of [
    Object.create(paper),Object.defineProperty({...paper},'script',{value:'x'}),
    {...paper,site:Object.defineProperty({...paper.site},'id',{get})},
    {...paper,entities:{...paper.entities,orders:list}},
    {...paper,settings:Object.defineProperty({},'maxPriceDrop',{get,enumerable:true})},
    {...paper,settings:JSON.parse('{"__proto__":{}}')}
  ])assert.throws(()=>derive(source),BlueprintError);
  assert.throws(()=>derive(paper,[{id:'orders',get note(){return get()}}]),BlueprintError);
  assert.equal(reads,0);
});

test('禁止关停必需规则、注入额外条件或使用未经规范化的复验清单',()=>{
  const {rules}=derive(paper);
  for(const edits of [null,{},[null],[{id:'orders',enabled:false}],[{id:'priceGuard',enabled:0}],
    [{id:'unlisted'}],[{id:'orders',required:false}],[{id:'orders',note:'a'},{id:'orders',note:'b'}],
    ...['x'.repeat(121),'<img>', '注\n释','\u202eabc',{},null].map(note=>[{id:'orders',note}])]){
    assert.throws(()=>derive(paper,edits),BlueprintError);
  }
  const modify=delta=>[{...rules[0],...delta},...rules.slice(1)];
  for(const forged of [[],null,rules.slice(1),rules.slice(0,-1),rules.toReversed(),[rules[0],...rules],
    modify({title:'新标题'}),modify({detail:'新内容'}),modify({enabled:false}),modify({required:false}),
    modify({note:' 空白 '}),modify({passed:true}),modify({id:rules[1].id})]){
    assert.throws(()=>rehearse(paper,forged),BlueprintError);
  }
});
