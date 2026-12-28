import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {normalize,routePath,staticPath,SiteError,decide} from './contract.mjs';
import {siteAction} from './lab.mjs';
import {buildStatic} from './static.mjs';
import {startCenter} from '../center/server.mjs';

const {samples:[pages,app]}=siteAction({action:'samples'});
const check=(manifest,baseline)=>siteAction(baseline===undefined?{action:'check',manifest}:{action:'check',manifest,baseline});

test('两个适配样例只在本机演练；静态清单逐字节对应随附的发布目录',t=>{
  const network=t.mock.method(globalThis,'fetch',()=>assert.fail('不应联网'));
  const root=fileURLToPath(new URL('./samples/public/',import.meta.url));
  assert.deepEqual(buildStatic(root,pages.site,pages.routes.map(r=>r.path)),pages);
  for(const source of [pages,app]){
    const report=check({...source,routes:source.routes.toReversed()},source);
    assert.equal(report.checks,source.routes.length*10);
    assert.equal(report.rules.length,4);
    assert.ok(report.rules.every(rule=>rule.passed));
    assert.deepEqual(report.manifest,source);
    assert.deepEqual(report.changes,[]);
    assert.throws(()=>{report.manifest.routes[0].access='owner'},TypeError);
    assert.throws(()=>{report.manifest.site.id='different'},TypeError);
  }
  assert.equal(network.mock.callCount(),0);
});

test('清单只允许固定站点、已知版本、唯一方法与路径，不执行访问器或泄漏输入',()=>{
  for(const path of ['//','/foo/','/foo/.hidden','/./a','/a?x','/a#b','/a%2Fb','/a..b','/a:b',
    '/'+('b'.repeat(65)), 'https://elsewhere.example.test/',null])assert.equal(routePath(path),false);
  for(const path of ['/index.html','/con.html','/COM1/app.js','/Nul/test.css','/file.htm','/file.zip'])
    assert.equal(staticPath(path),false);
  const home=app.routes[0],file=pages.routes[0];
  let reads=0;
  const getter=Object.defineProperty({...home},'access',{get(){reads++;return 'owner'}});
  const extra=Object.assign([home],{script:'not-for-output'});
  for(const input of [
    null, {}, Object.create(app), {...app,version:2},{...app,kind:'proxy'},
    {...app,site:{...app.site,token:'not-for-output'}},
    {...app,site:{...app.site,origin:'https://not-for-output.example.test/private'}},
    {...app,credentials:'not-for-output'}, {...app,routes:[home,home]},
    ...[[],[getter],extra,new Array(1),Array(49).fill(home)].map(routes=>({...app,routes})),
    ...[{method:'HEAD'},{method:'POST'},{access:'root'},{path:'/*'},{bytes:3},{role:'owner'}]
      .map(mod=>({...app,routes:[{...home,...mod}]})),
    ...[{bytes:0},{bytes:-1},{bytes:1.2},{bytes:8388609},{sha256:'x'.repeat(64)},{access:'member'}]
      .map(mod=>({...pages,routes:[{...file,...mod}]})),
    {...pages,routes:pages.routes.slice(1)},
    {...pages,routes:[...pages.routes,{...file,path:'/ABOUT.HTML'}]},
    {...pages,routes:Array.from({length:5},(_,i)=>({...file,path:i?'/'+i+'.png':'/',bytes:8388608}))}
  ])assert.throws(()=>normalize(input),err=>err instanceof SiteError&&!err.message.includes('not-for-output'));
  assert.equal(reads,0);
});

test('拒绝未声明入口，不推断站主自动继承会员身份，试用操作不更改配置',()=>{
  const plan=normalize(app);
  for(const [role,path,method,allowed] of [
    ['guest','/','GET',true],['guest','/orders','POST',false],['member','/orders','POST',true],
    ['owner','/orders','POST',false],['owner','/publish','POST',true],['member','/publish','POST',false],
    ['guest','/unknown','GET',false],['member','/account','DELETE',false]
  ]){
    const result=siteAction({action:'trial',manifest:app,role,path,method});
    assert.equal(result.allowed,allowed);
    assert.deepEqual(result,decide(plan,{role,path,method}));
  }
  for(const invalid of [{action:'deploy'},{action:'samples',site:app.site},
    {action:'trial',manifest:app,path:'/',method:'GET',role:'admin'},
    {action:'check',manifest:app,approved:true}])assert.throws(()=>siteAction(invalid),SiteError);
  assert.deepEqual(siteAction({action:'samples'}).samples,[pages,app]);
});

test('按路径与方法核对权限收放、增删以及同长度文件变动；不串站、不跨类型',()=>{
  for(const invalid of [pages,{...pages,site:app.site},
    {...app,site:{...app.site,id:'other'}},{...app,site:{...app.site,origin:pages.site.origin}}])
    assert.throws(()=>check(app,invalid),SiteError);
  const edited=structuredClone(app);
  edited.routes.find(r=>r.path==='/account').access='public';
  edited.routes.pop();
  edited.routes.push({path:'/drafts',method:'GET',access:'owner'});
  const {changes}=check(edited,app);
  assert.deepEqual(changes,[
    {label:'GET /account',before:'仅会员',after:'公开'},
    {label:'POST /publish',before:'仅站主',after:'未声明'},
    {label:'GET /drafts',before:'未声明',after:'仅站主'}
  ]);
  const changed=structuredClone(pages);
  changed.routes[1].sha256='9'.repeat(64);
  assert.equal(check(changed,pages).changes.length,1);
  assert.equal(check(changed,pages).changes[0].label,'GET /about.html');
});

test('已解锁的本机向导使用清单接口，拒绝跨来源、无令牌、过大或混入安装操作的请求',async t=>{
  const center=await startCenter({lookup:()=>assert.fail('无需域名查询')});
  t.after(()=>center.close());
  const {origin}=center;
  const post=(input,headers={},path='/api/sites')=>fetch(origin+path,{method:'POST',
    headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(input)});
  const action={action:'samples'};
  assert.equal((await post(action)).status,401);
  const {session}=await (await post({ticket:new URL(center.url).hash.slice(1)}, {},'/api/unlock')).json();
  const headers={'x-revive-session':session};
  const current=async()=>await (await fetch(origin+'/api/state',{headers})).json();
  const before=await current();
  assert.equal((await post(action,headers)).status,403);
  headers['x-revive-token']=before.token;
  for(const other of [{origin:'https://unrelated.example.test'},{'x-revive-token':'wrong'},{'sec-fetch-site':'cross-site'}])
    assert.equal((await post(action,{...headers,...other})).status,403);
  assert.equal((await fetch(origin+'/api/sites',{headers})).status,403);
  const result=await post(action,headers);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.deepEqual((await result.json()).samples,siteAction(action).samples);
  for(const input of [
    {action:'check',manifest:pages,baseline:pages},
    {action:'trial',manifest:app,role:'member',method:'POST',path:'/publish'}
  ]){
    const reply=await post(input,headers);
    assert.equal(reply.status,200);
    assert.deepEqual(await reply.json(),siteAction(input));
  }
  for(const bad of [{action:'approveIngress'},{action:'reset'},{...action,invalid:'x'.repeat(50000)},
    {action:'check',manifest:{...pages,password:'private-fixture'}}]){
    const response=await post(bad,headers);
    assert.equal(response.status,409);
    const body=await response.json();
    assert.deepEqual(Object.keys(body),['error']);
    assert.doesNotMatch(body.error,/private-fixture/);
  }
  assert.deepEqual(await current(),before);
});
