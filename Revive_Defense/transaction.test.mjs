import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLab} from './standalone/lab.mjs';

// The fixture starts an independent store and proxy with disposable state.
// Two ordinary client submissions may arrive in either order.
test('独立代理 · 同时提交订单、退货和审批只生效一次，业务冲突与网关拒绝分开记录',async t=>{
  const lab=await startLab();
  t.after(lab.close);
  const origin=lab.agent.url;
  function client(){
    let cookie='';
    return async(action,input)=>{
      const headers={cookie};
      if(input)Object.assign(headers,{origin,'content-type':'application/json'});
      const res=await fetch(origin+'/api/revive/'+action,{
        method:input?'POST':'GET',headers,body:input?JSON.stringify(input):undefined,
        redirect:'error',signal:AbortSignal.timeout(8000)
      });
      if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
      return {status:res.status,value:await res.json()};
    };
  }
  async function success(call,action,input){
    const reply=await call(action,input);
    assert.equal(reply.status,200,action);
    return reply.value;
  }
  async function double(call,action,input){
    const replies=await Promise.all([call(action,input),call(action,input)]);
    assert.deepEqual(replies.map(r=>r.status).sort(),[200,409],action);
  }
  const owner=client(),buyer=client(),observer=client();
  await success(owner,'setup',{name:'验收店主',password:randomUUID(),key:lab.store.setup});
  await success(buyer,'register',{name:'样本顾客',password:randomUUID()});
  await success(observer,'register',{name:'另一顾客',password:randomUUID()});
  await success(owner,'product',{name:'圆点本',cents:1800,stock:1,active:true});
  const [{id,version}]=(await success(buyer,'shop')).products;
  const invalid=await buyer('order',{id,version,cents:1800});
  assert.equal(invalid.status,400);
  assert.deepEqual(Object.keys(invalid.value),['error']);
  const unchanged=await success(owner,'shop');
  assert.equal(unchanged.orders.length,0);
  assert.equal(unchanged.products[0].stock,1);
  assert.equal(unchanged.products[0].version,version);
  await double(buyer,'order',{id,version});
  const placed=await success(buyer,'shop');
  assert.equal(placed.orders.length,1);
  assert.equal(placed.products[0].stock,0);
  const order=placed.orders[0].id;
  assert.deepEqual((await success(observer,'shop')).orders,[]);
  await double(buyer,'return',{id:order,reason:'改用横线本'});
  const requested=await success(owner,'shop');
  assert.equal(requested.orders[0].status,'requested');
  assert.equal(requested.products[0].stock,0);
  await double(owner,'decision',{id:order,accept:true});
  const returned=await success(owner,'shop');
  assert.equal(returned.orders.length,1);
  assert.equal(returned.orders[0].status,'returned');
  assert.equal(returned.orders[0].cents,1800);
  assert.equal(returned.products[0].stock,1);
  assert.equal(returned.products[0].version,version+2);
  const events=await success(owner,'defense?hours=6');
  assert.equal(events.total,1);
  assert.equal(events.counts.request,1);
  assert.equal(events.latest[0].status,400);
  assert.doesNotMatch(JSON.stringify(events),/圆点本|改用横线本|样本顾客|revive_lab_/);
  // A new confirmation after refreshing is a distinct order. Repeating that
  // confirmation returns its original receipt, not another inventory change.
  const next={id,version:returned.products[0].version,operationId:randomUUID()};
  const [first,repeat]=await Promise.all([success(buyer,'order',next),success(buyer,'order',next)]);
  assert.deepEqual(first,repeat);
  assert.equal((await buyer('order',{...next,version})).status,409);
  const final=await success(buyer,'shop');
  assert.equal(final.orders.length,2);
  assert.equal(final.orders[0].operationId,next.operationId);
  assert.ok(!Object.hasOwn(final.orders[1],'operationId'));
  assert.equal(final.products[0].stock,0);
  assert.equal(final.products[0].version,next.version+1);
  assert.deepEqual((await success(observer,'shop')).orders,[]);
  for(const view of [await success(owner,'shop'),await success(owner,'report'),await success(owner,'defense')])
    assert.ok(!JSON.stringify(view).includes(next.operationId));
});
