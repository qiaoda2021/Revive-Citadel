import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {archive,ArchiveError} from './archive.mjs';
import {samples,BlueprintError} from './blueprint.mjs';
import {openVault} from '../vault.mjs';
import {startCenter} from '../server.mjs';

const [paper,books]=samples;
const preview=(source,base=0,edits)=>({action:'preview',source,base,edits});
const confirm=({source,base,ticket})=>({action:'confirm',site:source.site,base,ticket});
const read=(source,version)=>({action:'read',site:source.site,version});
function isolated(t,options){
  const dna=archive(options);
  t.after(()=>dna.close());
  return dna.apply;
}

test('确认前不落库，确认不接受修改过的客户端报告、规则或站点',t=>{
  const apply=isolated(t);
  const first=apply(preview(paper));
  assert.equal(first.report.ok,true);
  assert.equal(first.changes.length,11);
  assert.deepEqual(apply({action:'list'}).sites,[]);
  const request=confirm(first);
  for(const invalid of [null,[],{action:'__proto__'},{...request,ticket:null},
    {...request,site:books.site},{...request,base:1},{...request,rules:[]},
    {...request,report:first.report},{...request,source:books},{...request,impact:first.impact}])
    assert.throws(()=>apply(invalid),ArchiveError);
  first.report.ok=false;
  first.rules[0].enabled=false;
  first.source.entities.orders.length=0;
  const {head,record}=apply(request);
  assert.equal(head,1);
  assert.equal(record.report.ok,true);
  assert.equal(record.rules[0].enabled,true);
  assert.deepEqual(record.source,paper);
  assert.throws(()=>apply(request),ArchiveError);
  assert.doesNotMatch(JSON.stringify(record),/ticket|expiresAt|privateKey|impact/);
  for(const version of [null,0,2,1.5,'1'])assert.throws(()=>apply(read(paper,version)),ArchiveError);
});

test('保存与恢复前按当前版本对照两条降价边界，演练影响不进入历史档案',t=>{
  const apply=isolated(t);
  const first=apply(preview(paper));
  assert.equal(first.impact.before,0);
  assert.equal(first.impact.after,6);
  assert.deepEqual(first.impact.price,{before:null,after:50,original:10000,rows:[
    {cents:5000,before:null,after:true},{cents:4999,before:null,after:false}
  ]});
  const v1=apply(confirm(first));
  const next=apply(preview({...paper,settings:{maxPriceDrop:35}},1));
  const rows=[
    {cents:6500,before:true,after:true},{cents:6499,before:true,after:false},
    {cents:5000,before:true,after:false},{cents:4999,before:false,after:false}
  ];
  assert.deepEqual(next.impact,{before:6,after:6,transitions:[],
    price:{before:50,after:35,original:10000,rows}});
  assert.deepEqual(apply(read(paper)),v1);
  next.impact.price.rows.length=0;
  const v2=apply(confirm(next));
  assert.equal(Object.hasOwn(v2.record,'impact'),false);
  const restored=apply({action:'previewRestore',site:paper.site,base:2,version:1});
  assert.deepEqual(restored.impact.price,{before:35,after:50,original:10000,
    rows:rows.map(({cents,before,after})=>({cents,before:after,after:before}))});
  assert.deepEqual(apply(read(paper)),v2);
  const v3=apply(confirm(restored));
  assert.deepEqual(v3.record.rules,v1.record.rules);
  assert.deepEqual(apply(read(paper,2)).record,v2.record);
});

test('关闭、移除和恢复规则时区分未检查和通过，单改备注或停用中的上限不模拟调价',t=>{
  const apply=isolated(t);
  apply(confirm(apply(preview(paper))));
  const disabled=apply(preview(paper,1,[{id:'priceGuard',enabled:false}]));
  assert.deepEqual(disabled.impact,{before:6,after:5,
    transitions:[{title:'降价保护',before:true,after:false}],
    price:{before:50,after:null,original:10000,rows:[
      {cents:5000,before:true,after:null},{cents:4999,before:false,after:null}
    ]}});
  apply(confirm(disabled));
  const stillOff=apply(preview({...paper,settings:{maxPriceDrop:99}},2));
  assert.deepEqual(stillOff.impact,{before:5,after:5,transitions:[],price:null});
  const note=apply(preview(paper,2,[{id:'orders',note:'门店复核'}]));
  assert.deepEqual(note.impact,stillOff.impact);
  const enabled=apply(preview(paper,2,[{id:'priceGuard',enabled:true}]));
  assert.deepEqual(enabled.impact.transitions,[{title:'降价保护',before:false,after:true}]);
  assert.equal(enabled.impact.price.before,null);
  const reduced=apply(preview({...books,site:paper.site,settings:{}},2));
  const transitions=['库存下限','收藏隔离','退货去重','降价保护']
    .map(title=>({title,before:title!=='降价保护',after:null}));
  assert.deepEqual(reduced.impact,{before:5,after:2,transitions,price:null});
  apply(confirm(reduced));
  const restore=apply({action:'previewRestore',site:paper.site,version:2,base:3});
  assert.deepEqual(restore.impact,{before:2,after:5,price:null,
    transitions:transitions.map(({title,before})=>({title,before:null,after:before}))});
});

test('站点绑定、过期预览、并发标签页、跨店复验和历史恢复彼此隔离',t=>{
  let clock=1000;
  const apply=isolated(t,{now:()=>clock});
  const stale=apply(preview(paper));
  clock=stale.expiresAt;
  assert.throws(()=>apply(confirm(stale)),/失效/);
  const a=apply(preview(paper)),b=apply(preview(books));
  const another=apply(preview(paper,0,[{id:'priceGuard',enabled:false}]));
  apply(confirm(a));
  assert.throws(()=>apply(confirm(another)),/版本/);
  const other=apply(confirm(b));
  assert.equal(other.record.report.checks,8);
  assert.equal(apply({action:'list'}).sites.length,2);
  const wrong={...paper,site:{...paper.site,origin:books.site.origin}};
  for(const action of [preview(wrong,1),read(wrong),{action:'retest',site:wrong.site,version:1},
    {action:'previewRestore',site:wrong.site,version:1,base:1}])
    assert.throws(()=>apply(action),ArchiveError);
  const updated=apply(preview(paper,1,[{id:'priceGuard',enabled:false,note:'店主已核对'}]));
  assert.equal(updated.report.checks,12);
  assert.deepEqual(updated.changes,[
    {label:'降价保护',before:'已开启',after:'已关闭'},
    {label:'降价保护 · 备注',before:'无',after:'「店主已核对」'}
  ]);
  const v2=apply(confirm(updated));
  const restore=apply({action:'previewRestore',site:paper.site,version:1,base:2});
  assert.deepEqual(apply(read(paper)),v2);
  assert.equal(restore.report.checks,15);
  assert.throws(()=>apply({...confirm(restore),version:2}),ArchiveError);
  const v3=apply(confirm(restore));
  assert.deepEqual(v3.history.map(v=>[v.version,v.restoredFrom]),[[3,1],[2,null],[1,null]]);
  assert.deepEqual(v3.record.rules,apply(read(paper,1)).record.rules);
  assert.deepEqual(apply(read(paper,2)).record,v2.record);
  assert.deepEqual(apply({action:'retest',site:paper.site,version:2}).report,v2.record.report);
  assert.deepEqual(apply(read(paper)),v3);
  assert.deepEqual(apply(read(books)),other);
});

test('重新导入检测字段、规则、阈值的增减，保留仍适用的店主编辑，拒绝无变化或失败的保存',t=>{
  const apply=isolated(t);
  const edits=[{id:'orders',note:'按顾客查看'},{id:'priceGuard',enabled:false}];
  const first=apply(confirm(apply(preview(paper,0,edits))));
  const same=structuredClone(paper);
  same.entities.orders.reverse();
  const repeat=apply(preview(same,1));
  assert.deepEqual(repeat.changes,[]);
  assert.equal(repeat.ticket,null);
  assert.equal(Object.hasOwn(repeat,'impact'),false);
  const literal=apply(preview(same,1,[{id:'price',note:'无'}]));
  assert.deepEqual(literal.changes,[{label:'成交价快照 · 备注',before:'无',after:'「无」'}]);
  const incomplete=structuredClone(paper);
  incomplete.entities.orders=['id','product','cents'];
  const rejected=apply(preview(incomplete,1));
  assert.equal(rejected.ticket,null);
  assert.equal(Object.hasOwn(rejected,'impact'),false);
  assert.equal(rejected.report.ok,false);
  assert.throws(()=>apply(confirm(rejected)),ArchiveError);
  assert.throws(()=>apply(preview(paper,1,[{id:'orders',enabled:false}])),BlueprintError);
  assert.deepEqual(apply(read(paper)),first);
  const smaller={...books,site:paper.site};
  const updated=apply(preview(smaller,1));
  assert.equal(updated.rules.at(-1).enabled,false);
  assert.equal(updated.rules[0].note,'按顾客查看');
  assert.equal(updated.changes.find(c=>c.label==='收藏隔离').after,'无');
  assert.equal(updated.changes.find(c=>c.label==='单次降价上限').after,'30%');
  assert.ok(updated.changes.some(c=>c.label==='商品字段'&&c.before.includes('stock')&&!c.after.includes('stock')));
  apply(confirm(updated));
  const restored=apply(preview(paper,2));
  assert.equal(restored.changes.find(c=>c.label==='收藏隔离').after,'必需');
});

test('本机专属库保留双站历史和旧向导进度，清空接入不会清空档案；未确认预览不能跨重启',async t=>{
  const home=mkdtempSync(join(tmpdir(),'revive-dna-'));
  let storage,dna;
  t.after(()=>{dna?.close();storage?.close();rmSync(home,{recursive:true,maxRetries:3})});
  storage=openVault(home);
  const progress={current:{step:3},privateData:{receiptKey:'fixture-not-for-archive'}};
  storage.save(progress);
  dna=archive({storage});
  const a=dna.apply(confirm(dna.apply(preview(paper))));
  const b=dna.apply(confirm(dna.apply(preview(books))));
  const draft=dna.apply(preview(paper,1,[{id:'orders',note:'未确认'}]));
  assert.deepEqual(storage.load(),progress);
  assert.doesNotMatch(JSON.stringify(a),/fixture-not-for-archive|receiptKey/);
  storage.save(null);
  dna.close();
  storage.close();
  storage=openVault(home);
  dna=archive({storage});
  assert.equal(storage.load(),null);
  assert.deepEqual(dna.apply(read(paper)),a);
  assert.deepEqual(dna.apply(read(books)),b);
  assert.throws(()=>dna.apply(confirm(draft)),ArchiveError);
});

test('档案 API 只接受已解锁的同源请求与写令牌，不泄露向导信息，也不能推进安装',async t=>{
  const app=await startCenter();
  t.after(()=>app.close());
  const {origin}=app;
  const post=(path,data,headers={})=>fetch(origin+'/api/'+path,{method:'POST',
    headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const list={action:'list'};
  assert.equal((await post('dna',list)).status,401);
  const {session}=await (await post('unlock',{ticket:new URL(app.url).hash.slice(1)})).json();
  const headers={'x-revive-session':session};
  const state=async()=>await (await fetch(origin+'/api/state',{headers})).json();
  const before=await state();
  assert.equal((await post('dna',list,headers)).status,403);
  headers['x-revive-token']=before.token;
  assert.equal((await post('dna',list,{...headers,origin:'https://unrelated.example.test'})).status,403);
  assert.equal((await fetch(origin+'/api/dna',{headers})).status,403);
  for(const data of [{action:'approveIngress'},{action:'reset'},preview({...paper,secret:'private-test'}),
    {...preview(paper),report:{ok:true}},{...list,unused:'x'.repeat(50000)}]){
    const response=await post('dna',data,headers);
    assert.equal(response.status,409);
    const result=await response.json();
    assert.deepEqual(Object.keys(result),['error']);
    assert.doesNotMatch(result.error,/private-test/);
  }
  const draft=await (await post('dna',preview(books),headers)).json();
  const saved=await post('dna',confirm(draft),headers);
  assert.equal(saved.status,200);
  assert.equal(saved.headers.get('cache-control'),'no-store');
  assert.equal((await saved.json()).head,1);
  assert.equal((await post('action',{...confirm(draft),revision:0},headers)).status,409);
  assert.deepEqual(await state(),before);
});
