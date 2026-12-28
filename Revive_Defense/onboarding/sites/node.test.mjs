import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {setImmediate as tick} from 'node:timers/promises';
import {SiteError} from './contract.mjs';
import {protectNode} from './node.mjs';

const host='books.example.test:8443';
function fixture(){
  return {version:1,kind:'node',site:{id:'books',origin:'https://'+host},routes:[
    {method:'GET',path:'/',access:'public'},
    {method:'GET',path:'/books',access:'member'},
    {method:'POST',path:'/books',access:'member'},
    {method:'PUT',path:'/books',access:'owner'},
    {method:'PATCH',path:'/books',access:'owner'},
    {method:'DELETE',path:'/books',access:'owner'}
  ]};
}

// The Host identifies the declared app; all connections use a local ephemeral port.
async function local(t,callbacks,manifest=fixture(),duplicate=false){
  const listener=protectNode(manifest,callbacks);
  const server=createServer({rejectNonStandardBodyWrites:true},listener);
  if(duplicate)server.on('request',listener);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  const destination={hostname:'127.0.0.1',port:server.address().port,agent:false};
  return function send(method='GET',path='/',headers={},body,signal=AbortSignal.timeout(8000)){
    return new Promise((resolve,reject)=>{
      const options={...destination,method,path,signal,headers:Array.isArray(headers)?headers:{host,...headers}};
      if(body!==undefined)options.headers['content-length']=String(Buffer.byteLength(body));
      const req=request(options,res=>{
        const chunks=[];
        res.on('data',part=>chunks.push(part));
        res.on('error',reject);
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));
      });
      req.on('error',reject);
      req.end(body);
    });
  };
}

test('Node 适配器只注册规范 Node 清单和显式的服务端回调',()=>{
  const good={identify:()=> 'guest',handle:()=>{}};
  const other={...fixture(),kind:'static',routes:[{method:'GET',path:'/',access:'public',bytes:1,sha256:'0'.repeat(64)}]};
  for(const invalid of [null,other,{...fixture(),routes:[]},{...fixture(),upstream:fixture().site.origin}])
    assert.throws(()=>protectNode(invalid,good),SiteError);
  for(const bad of [null,{},Object.create(good),{...good,identify:'owner'},{...good,handle:null},
    {...good,get identify(){throw Error('不读取属性函数')}}])
    assert.throws(()=>protectNode(fixture(),bad),SiteError);
});

test('识别前拒绝不属于本站的 Host、未知路由、方法变化与非固定路径',async t=>{
  let seen=0;
  const plan=fixture(),callbacks={
    identify(){seen++;return 'guest'},
    handle(req,res,role){res.end(role)}
  };
  const send=await local(t,callbacks,plan);
  plan.site.origin='https://other.example.test';
  plan.routes[1].access='public';
  callbacks.identify=()=> 'owner';
  for(const headers of [{host:'books.example.test'},{host:'other.example.test'},
    ['Host',host,'Host',host,'Connection','close']])
    assert.equal((await send('GET','/',headers)).status,403);
  for(const path of ['/?','/?page=1','/books/','/books#section','//books','/%62ooks'])
    assert.equal((await send('GET',path)).status,400);
  for(const [method,path] of [['GET','/Books'],['POST','/'],['HEAD','/'],['OPTIONS','/books']])
    assert.equal((await send(method,path)).status,403);
  assert.equal(seen,0);
  assert.equal((await send('GET','/books',{'x-role':'member'})).status,403);
  assert.equal((await send()).body,'guest');
  assert.equal(seen,2);
});

test('只信服务端会话，每种方法独立授权；重复注册同一监听器也只交付一次原始数据',async t=>{
  const sessions=new Map([['sid=one','member'],['sid=two','owner']]);
  const deliveries=[];
  let identified=0;
  const send=await local(t,{
    async identify(req){
      identified++;
      await tick();
      return sessions.get(req.headers.cookie)??'guest';
    },
    async handle(req,res,role){
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      deliveries.push([req.method,role,Buffer.concat(chunks).toString()]);
      res.end(role);
    }
  },fixture(),true);
  for(const [cookie,role] of [['sid=one','member'],['sid=two','owner'],['sid=expired','guest']]){
    const headers={cookie,'x-role':'owner','x-revive-role':'member'};
    assert.equal((await send('GET','/',headers)).body,role);
    for(const method of ['GET','POST','PUT','PATCH','DELETE']){
      const allowed=role===(['GET','POST'].includes(method)?'member':'owner');
      const body=method==='GET'?'':'虚构商品';
      const before=deliveries.length;
      const response=await send(method,'/books',headers,body||undefined);
      assert.equal(response.status,allowed?200:403,method+' '+role);
      assert.equal(deliveries.length,before+Number(allowed));
      if(allowed)assert.deepEqual(deliveries.at(-1),[method,role,body]);
    }
  }
  assert.equal(identified,18);
});

test('无法确认身份或异步识别后请求发生改变时，不回退访客也不调用业务',async t=>{
  let identify,called=0;
  const send=await local(t,{identify:req=>identify(req),handle(req,res){called++;res.end()}});
  for(const role of [null,undefined,'admin',{role:'owner'},false]){
    identify=()=>role;
    assert.equal((await send()).status,403);
  }
  for(const change of [r=>r.url='/',r=>r.method='POST',r=>r.headers.host='other.example.test',
    r=>r.headers.cookie='sid=other',r=>r.headersDistinct.cookie=['sid=other'],r=>r.rawHeaders.push('Host',host)]){
    identify=async req=>{await tick();change(req);return 'member'};
    assert.equal((await send('GET','/books')).status,403);
  }
  for(identify of [()=>{throw Error('private details')},async()=>{await tick();throw Error('private details')}]){
    const result=await send();
    assert.equal(result.status,503);
    assert.doesNotMatch(result.body,/private/);
    assert.equal(result.headers['cache-control'],'no-store');
  }
  assert.equal(called,0);
});

test('写入发生异常时不重试，不透出待发内容，也不重新发送已开始的响应',async t=>{
  let calls=0;
  const send=await local(t,{
    identify:()=> 'member',
    async handle(req,res){
      calls++;
      if(calls===1){
        res.setHeader('Set-Cookie','fixture=private');
        res.setHeader('Content-Length','100');
      }else if(calls===2)res.write('partial');
      else res.end('done');
      await tick();
      throw Error('private details');
    }
  });
  const result=await send('POST','/books');
  assert.equal(result.status,500);
  assert.equal(result.headers['set-cookie'],undefined);
  assert.doesNotMatch(result.body,/private/);
  await assert.rejects(send('POST','/books'),{code:'ECONNRESET'});
  assert.equal((await send('POST','/books')).body,'done');
  await tick();
  assert.equal(calls,3);
});

test('身份待核实时客户端主动断开，不再交付写入', {timeout:10000},async t=>{
  const controller=new AbortController();
  const done=Promise.withResolvers();
  let calls=0;
  const send=await local(t,{
    async identify(req){
      const closed=new Promise(resolve=>req.socket.once('close',resolve));
      controller.abort();
      await closed;
      done.resolve();
      return 'member';
    },
    handle(){calls++}
  });
  await assert.rejects(send('POST','/books',{},undefined,controller.signal),{name:'AbortError'});
  await done.promise;
  await tick();
  assert.equal(calls,0);
});
