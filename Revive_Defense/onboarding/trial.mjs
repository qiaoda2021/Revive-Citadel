// Closed-loop exercise with a private fixture. Both ports are allocated by
// the OS here. No submitted profile, routes, cookies or addresses enter it.
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {startAgent} from '../standalone/agent.mjs';
import {site,viewsFor,example} from './stationery.mjs';
import {checkContract,report} from './compatibility.mjs';

const host='127.0.0.1';
const siteHost=new URL(site.origin).host;
const key=()=>randomBytes(32).toString('base64url');

function testStore(){
  const secret=key(),expected=Buffer.from(secret),sessions=new Map();
  function issue(no){
    const cookie='__Host-revive='+key();
    sessions.set(cookie,no);
    return cookie;
  }
  const store={mode:'normal',calls:0,sessions,member:issue(81),second:issue(82),owner:issue(90)};
  store.server=createServer((req,res)=>{
    const link=Buffer.from(req.headers['x-revive-link']||'');
    if(link.length!==expected.length||!timingSafeEqual(link,expected)||req.headers.host!==siteHost||
       req.headers['x-forwarded-proto']!=='https'||req.method!=='GET')return res.writeHead(403).end();
    store.calls++;
    const no=sessions.get(req.headers.cookie)??null;
    const {session,shop}=viewsFor(no);
    res.setHeader('Content-Type','application/json');
    res.setHeader('Cache-Control','no-store');
    // Faults are controlled only by this exercise, never by an HTTP request.
    if(req.url==='/api/revive/session')
      return res.end(JSON.stringify(store.mode==='broken'?{user:{role:'unknown'}}:session));
    if(req.url==='/api/revive/shop'||req.url==='/api/revive/shop?view=overview')
      return res.end(JSON.stringify(store.mode==='mixed'?viewsFor(82).shop:shop));
    res.writeHead(404).end('{}');
  });
  store.pair=()=>({port:store.server.address().port,secret,cookieName:'__Host-revive',
    available:()=>store.mode!=='offline'&&store.server.listening});
  return store;
}

function client(port,proxySecret){
  return (path,cookie,method='GET',domain=siteHost)=>new Promise((resolve,reject)=>{
    const headers={host:domain,'x-forwarded-proto':'https','x-real-ip':'192.0.2.15','x-revive-proxy':proxySecret};
    if(cookie)headers.cookie=cookie;
    const req=request({host,port,path:'/api/revive/'+path,method,headers,agent:false,
      signal:AbortSignal.timeout(5000)},res=>{
      let text='';
      res.setEncoding('utf8');
      res.on('data',part=>{text+=part});
      res.on('error',reject);
      res.on('end',()=>{
        let data;
        try{if(text)data=JSON.parse(text)}catch{}
        resolve({status:res.statusCode,headers:res.headers,data,text});
      });
    });
    req.on('error',reject);
    req.end();
  });
}

export async function trial(){
  const store=testStore(),proxySecret=key();
  let agent;
  try{
    store.server.listen(0,host);
    await once(store.server,'listening');
    agent=await startAgent(store.pair(),{origin:site.origin,proxySecret,historyFile:':memory:'});
    const read=client(Number(new URL(agent.url).port),proxySecret);
    const contract=example(),checks=[];
    const verify=(item,ok,detail)=>checks.push({item,status:ok?'pass':'fail',detail:ok?detail:'本机联调结果与预期不符，请暂停接入并核对该项。'});
    const wrong=await read('shop',null,'GET','other.example.test');
    verify('入口隔离',wrong.status===403&&store.calls===0,'站点不匹配时返回 403，未调用店铺。');

    for(const role of ['guest','member','owner']){
      const session=await read('session',store[role]);
      const shop=await read('shop',store[role]);
      contract.samples[role]={session:session.data,shop:shop.data};
      verify({guest:'访客读取',member:'顾客读取',owner:'店主读取'}[role],
        session.status===200&&shop.status===200&&session.headers['x-revive-defense']==='1',
        '会话和商城均通过本机代理。');
    }
    const mine=contract.samples.member.shop,other=(await read('shop',store.second)).data;
    verify('两名顾客',isDeepStrictEqual(mine,viewsFor(81).shop)&&isDeepStrictEqual(other,viewsFor(82).shop)&&
      mine.orders[0]?.cents===2100&&mine.products[0]?.cents===2500&&other.orders[0]?.uid===82,
      '两人只收到自己的订单，历史成交价未随商品调价变化。');

    const guest=await read('defense'),customer=await read('defense',store.member);
    const owner=await read('defense?hours=6',store.owner);
    verify('店主权限',guest.status===401&&customer.status===403&&owner.status===200,
      '查看拦截记录时访客收到 401、顾客收到 403、店主收到 200。');
    store.mode='mixed';
    const mixed=await read('shop',store.member),head=await read('shop',store.member,'HEAD');
    verify('错发订单',mixed.status===502&&head.status===502&&head.text===''&&
      typeof mixed.data?.error==='string'&&Object.keys(mixed.data).length===1&&!mixed.text.includes('阿榆'),
      '混入他人订单时 GET 和 HEAD 均返回 502，未交付订单。');
    store.mode='broken';
    const broken=await read('shop',store.member);
    store.mode='offline';
    const offline=await read('shop');
    store.mode='normal';
    const history=await read('defense?hours=24',store.owner);
    verify('故障分类',broken.status===503&&offline.status===503&&history.status===200&&
      history.data?.counts?.egress===2&&history.data?.counts?.request===1&&history.data.total===3,
      '会话异常和店铺离线均返回 503，未增加拦截数。');
    store.sessions.delete(store.owner);
    const expired=await read('defense',store.owner);
    verify('会话失效',expired.status===401,'服务端撤销会话后，原店主不能再读记录。');
    return report([...checkContract(contract).checks,...checks],true);
  }finally{
    try{await agent?.close()}
    finally{
      if(store.server.listening)await new Promise(resolve=>{
        store.server.close(resolve);
        store.server.closeAllConnections();
      });
    }
  }
}
