import {randomBytes} from 'node:crypto';
import {openReady,probe,StartupError} from './workspace.mjs';

// Exercise the actual middleware and HTTP store using fresh memory-only
// databases. Do not seed the user's store or consult external services.
export async function selfCheck(){
  const app=await openReady({memory:true});
  const passed=[];
  const check=(ok,title)=>{
    if(!ok)throw new StartupError('隔离自检未通过：'+title+'。已停止启动。');
    passed.push(title);
  };
  async function call(path,user,body,status=200){
    const headers={};
    if(user)headers.cookie=user.cookie;
    if(body)Object.assign(headers,{origin:app.base,'content-type':'application/json','x-revive-user':String(user?.id||0)});
    const result=await probe(app.port,'/api/revive/'+path,headers,body);
    if(result.status!==status)throw new StartupError('隔离自检未通过：'+path.split('?')[0]+'，HTTP '+result.status+'。');
    const data=JSON.parse(result.bytes);
    if(path==='setup'||path==='register'){
      const cookie=result.headers['set-cookie']?.[0]?.split(';')[0];
      if(!cookie||!data.user?.id)throw new StartupError('隔离自检未能建立会话。');
      return {cookie,id:data.user.id};
    }
    return data;
  }
  try{
    for(const path of ['/revive','/revive/app.js','/revive/app.css']){
      const res=await probe(app.port,path);
      if(res.status!==200||!res.bytes.length)throw new StartupError('工作台静态资源不完整。');
    }
    check(!!app.auth.setupKey,'工作台入口与防护标识');
    const password=()=>randomBytes(24).toString('base64url');
    const owner=await call('setup',null,{name:'自检店主',password:password(),key:app.auth.setupKey});
    const member=await call('register',null,{name:'自检顾客',password:password()});
    const state=await call('state',owner);
    check(!app.auth.setupKey&&state.lastRun?.version===state.version&&state.lastRun.checks.length>0&&
      state.lastRun.checks.every(c=>c.ok),'店主初始化与当前规则巡检');
    await call('product',owner,{name:'演练本',active:true,cents:2100,stock:2});
    const item=(await call('shop',member)).products[0];
    await call('order',member,{id:item.id,version:item.version});
    const mine=await call('shop',member);
    check(mine.orders.length===1&&mine.orders[0].cents===2100&&mine.products[0].stock===1,'下单、库存与成交快照');
    const guest=await call('shop');
    await call('defense?hours=6',member,undefined,403);
    check(guest.orders.length===0&&guest.customers.length===0,'访客隔离与店主权限');
    await call('state?hours=12',owner,undefined,400);
    const report=await call('defense?hours=6',owner);
    check(report.profile==='normal'&&report.total===1&&report.counts.request===1&&
      report.latest[0]?.status===400&&!report.truncated&&report.pulse?.seconds===60&&
      report.pulse.buckets.length===6&&report.pulse.buckets.reduce((n,b)=>n+b.blocked,0)===1,
      '网关近一分钟、请求拒绝与拦截记录回读');
    // A price is never part of the paired buyer's order command. Exercise
    // the real ingress check only on the disposable in-memory shop.
    const current=mine.products[0];
    await call('order',member,{id:current.id,version:current.version,cents:current.cents},400);
    const after=await call('shop',member);
    const history=await call('defense?hours=6',owner);
    const latest=history.latest[0];
    check(history.total===report.total+1&&history.counts.request===report.counts.request+1&&
      history.pulse.buckets.reduce((n,b)=>n+b.blocked,0)===2&&
      !history.truncated&&latest?.id!==report.latest[0].id&&latest?.status===400&&latest.kind==='request'&&
      after.orders.length===1&&after.orders[0].id===mine.orders[0].id&&
      after.products[0].stock===current.stock&&after.products[0].version===current.version,
      '多余价格字段已拦截，订单和库存未变');
    return passed;
  }finally{
    await app.close();
  }
}
