import {randomUUID} from 'node:crypto';
import {startLab} from '../../standalone/lab.mjs';
import {checkContract} from '../compatibility.mjs';
import {example} from '../stationery.mjs';

export function confirmFixture(){
  return checkContract(example()).status==='compatible';
}

export async function demoStore(){
  const lab=await startLab();
  let cookie='';
  const call=async(path,body,expected=200)=>{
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
    return reply.json();
  };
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
      async probe(){
        const before=await status();
        await call('state?hours=12',undefined,400);
        const after=await status();
        if(after.total!==before.total+1||after.latest[0]?.status!==400||
           after.latest[0]?.kind!=='request')throw Error('Missing event');
        return {blocked:after.total};
      }
    };
  }catch(error){await lab.close();throw error}
}
