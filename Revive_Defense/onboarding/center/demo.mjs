import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {startLab} from '../../standalone/lab.mjs';
import {checkContract} from '../compatibility.mjs';
import {example} from '../stationery.mjs';

export function confirmFixture(){
  return checkContract(example()).status==='compatible';
}

// Every visitor has a separate session. Only the paired loopback proxy can be
// contacted, including for reads used to verify the effects of each write.
function client(lab){
  let cookie='';
  return async(path,body,expected=200)=>{
    const headers={cookie};
    if(body)Object.assign(headers,{origin:lab.agent.url,'content-type':'application/json'});
    const reply=await fetch(lab.agent.url+'/api/revive/'+path,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      headers,redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if(reply.status!==expected||
       (path==='session'&&reply.headers.get('x-revive-defense')!=='1'))throw Error('Unexpected demo response');
    const session=reply.headers.get('set-cookie');
    if(session)cookie=session.split(';')[0];
    const data=await reply.json();
    return expected===200?data:reply.status;
  };
}

async function verifyPurchase(lab,owner,fixture,status){
  const check=ok=>{if(!ok)throw Error('Unexpected demo transaction')};
  const before=await status();
  const buyer=client(lab),other=client(lab),guest=client(lab);
  const {user}=await buyer('register',{name:'小竹',password:randomUUID()});
  const second=await other('register',{name:'阿榆',password:randomUUID()});
  check(user.role==='member'&&second.user.role==='member'&&second.user.id!==user.id);
  const item=shop=>shop.products.find(p=>p.name===fixture.name);
  const initial=item(await buyer('shop'));
  check(initial.cents===fixture.cents&&initial.stock>0);
  const {id,version}=initial;
  // Repeat a confirmed action once on this disposable shop only. A 409 by
  // itself cannot prove that the order and inventory stayed unchanged.
  const duplicates={};
  async function repeat(send,action,payload,confirmed){
    const code=await send(action,payload,409);
    const observed=await owner('shop');
    check(isDeepStrictEqual(observed.orders,confirmed.orders)&&
      isDeepStrictEqual(observed.products,confirmed.products));
    duplicates[action]={status:code,stock:item(observed).stock};
  }
  await buyer('favorite',{id,saved:true});
  const purchase={id,version};
  await buyer('order',purchase);
  const sale=await owner('shop');
  const placed=item(sale),[order]=sale.orders;
  check(placed.id===id&&placed.stock===initial.stock-1&&sale.orders.length===1&&
    order.uid===user.id&&order.product===id&&order.cents===initial.cents&&order.status==='placed');
  await repeat(buyer,'order',purchase,sale);

  await owner('product',{...placed,cents:placed.cents+500});
  const updated=await buyer('shop');
  check(updated.favorites.includes(id)&&item(updated).cents===initial.cents+500&&
    updated.orders.length===1&&updated.orders[0].id===order.id&&updated.orders[0].cents===order.cents);
  for(const visit of [guest,other]){
    const view=await visit('shop');
    check(!view.orders.length&&!view.favorites.length&&!view.customers.length);
  }
  const request={id:order.id,reason:'想换一本横线本'};
  await buyer('return',request);
  const pending=await owner('shop');
  check(pending.orders.length===1&&pending.orders[0].id===order.id&&pending.orders[0].status==='requested'&&
    pending.orders[0].cents===order.cents&&item(pending).stock===placed.stock);
  await repeat(buyer,'return',request,pending);
  const approval={id:order.id,accept:true};
  await owner('decision',approval);
  const approved=await owner('shop');
  check(approved.orders.length===1&&approved.orders[0].id===order.id&&approved.orders[0].status==='returned'&&
    approved.orders[0].cents===order.cents&&item(approved).stock===initial.stock);
  await repeat(owner,'decision',approval,approved);
  const result=await buyer('shop');
  const returned=item(result),[receipt]=result.orders;
  check(result.orders.length===1&&receipt.id===order.id&&receipt.status==='returned'&&receipt.cents===order.cents&&
    returned.id===id&&returned.stock===initial.stock&&returned.cents===item(updated).cents);
  const after=await status();
  check(after.total===before.total&&after.latest[0]?.id===before.latest[0]?.id);
  return {ok:true,product:fixture.name,paidCents:receipt.cents,currentCents:returned.cents,
    stock:[initial.stock,placed.stock,returned.stock],duplicates,blockedBefore:before.total,blockedAfter:after.total,at:after.now};
}

export async function demoStore(){
  const lab=await startLab();
  const call=client(lab);
  try{
    await call('setup',{key:lab.store.setup,name:'纸鹤店主',password:randomUUID()});
    const products=example().samples.guest.shop.products;
    for(const {name,cents} of products)await call('product',{name,cents,stock:3,active:true});
    const status=async()=>{
      const data=await call('defense?hours=24');
      if(data.truncated||!Number.isSafeInteger(data.total))throw Error('History unavailable');
      return data;
    };
    return {
      close:lab.close,
      async check(){
        const owner=(await call('session')).user?.role==='owner';
        const shop=await call('shop');
        const record=await status();
        return [
          {title:'独立代理',detail:'店铺与代理分别运行，当前仅监听本机。',passed:lab.agent.pid!==lab.store.pid},
          {title:'店主身份',detail:'服务器已核验测试账号和防护标记。',passed:owner},
          {title:'商城响应',detail:'店铺商品可通过代理正常读取。',passed:shop.products.length===products.length},
          {title:'拦截记录',detail:'店主能读取这次演练的独立历史库。',passed:record.hours===24}
        ];
      },
      trial:()=>verifyPurchase(lab,call,products[0],status),
      async probe(){
        const before=await status();
        await call('state?hours=12',undefined,400);
        const after=await status();
        const event=after.latest[0];
        if(after.total!==before.total+1||event?.status!==400||event.kind!=='request'||
           event.group!=='invalid'||event.id===before.latest[0]?.id)throw Error('Missing event');
        return {blocked:after.total,at:event.at,status:event.status};
      }
    };
  }catch(error){await lab.close();throw error}
}
