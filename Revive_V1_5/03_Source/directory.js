(function(root){
'use strict';
root.ReviveCustomers=function({t,btn,chip,icon,header,bottom,options,intro,render,show,esc,reasons,load}){
 const rows=root.ReviveDirectory,remote=!rows.length;
 let loading=false,failed=false;
 const cities={杭州:'Hangzhou',上海:'Shanghai',苏州:'Suzhou',成都:'Chengdu',南京:'Nanjing',广州:'Guangzhou',深圳:'Shenzhen',青岛:'Qingdao',北京:'Beijing',武汉:'Wuhan',西安:"Xi'an",长沙:'Changsha'};
 const tiers=()=>({standard:t('普通','Member'),silver:t('银卡','Silver'),gold:t('金卡','Gold')});
 const states=()=>({paid:t('待发货','Paid'),shipping:t('运输中','In transit'),done:t('已完成','Completed'),review:t('售后审核','In review'),declined:t('已驳回','Declined'),refunded:t('已退款','Refunded')});
 const styles={paid:'neutral',shipping:'blue',done:'ok',review:'warn',declined:'neutral',refunded:'neutral'};
 const B=(a,label,ic='',v='',cl='btn',attr='')=>btn('cust-'+a,label,cl,ic,v,attr);
 const glyph=c=>'<span class="cx-avatar cx-'+c.tier+'">'+c.alias[0]+'</span>';
 const country=c=>t(c.city,cities[c.city]);
 const sum=c=>c.orders.reduce((n,o)=>n+o.amount,0);
 const labels=()=>({all:t('全部客户','All customers'),repeat:t('复购客户','Repeat buyers'),claims:t('有售后','With returns'),open:t('待审核','In review'),transit:t('运输中','In transit')});
 let query='',filter='all',pageNum=0,focusId=rows[0]?.id;
 const n=8;
 function tickets(){
  return rows.flatMap(c=>c.orders.filter(o=>o.claim).map(o=>({id:o.claim.id,reason:o.claim.reason,name:c.alias,contact:c.id,note:t(...o.claim.note)})));
 }
 function filtered(){
  const key=query.trim().toLowerCase();
  return rows.filter(c=>{
   const eligible=filter==='repeat'?c.orders.length>1:filter==='claims'?c.orders.some(o=>o.claim):filter==='open'?c.orders.some(o=>o.state==='review'):filter==='transit'?c.orders.some(o=>o.state==='shipping'):true;
   const cells=[c.alias,c.id,c.city,cities[c.city],c.tail,...c.orders.flatMap(o=>[o.id,o.claim?.id||''])];
   return eligible&&(!key||cells.some(v=>v.toLowerCase().includes(key)))
  });
 }
 function summary(){
  const all=rows.flatMap(c=>c.orders),returns=all.filter(o=>o.claim);
  let data=[[rows.length,t('虚构客户','Customers'),'list'],[all.length,t('关联订单','Orders'),'board'],[returns.length,t('7 天内售后','Returns · 7 days'),'file'],[rows.filter(c=>c.orders.length>1).length,t('复购客户','Repeat buyers'),'stack']];
  return '<div class="cx-counts card">'+data.map(([value,tag,ic])=>'<div>'+icon(ic,22)+'<span><strong>'+value+'</strong>'+tag+'</span></div>').join('')+'</div>';
 }
 function detail(c){
  if(!c)return '';
  const list=c.orders.map(o=>'<div class="cx-order"><div class="between"><strong>'+t(...o.product)+'</strong><b>¥'+o.amount+'</b></div><div class="between"><small>'+o.id+' · '+o.date+'</small>'+chip(states()[o.state],styles[o.state])+'</div>'+
   (o.claim?'<div class="cx-note"><b>'+o.claim.id+' · '+reasons()[o.claim.reason]+' · '+o.claim.date.slice(5)+'</b><br>'+t(...o.claim.note)+'</div>':'')+'</div>').join('');
  return '<section class="card cx-profile" id="cx-profile" aria-live="polite"><div class="cx-info"><div class="flex">'+glyph(c)+'<div><h2>'+c.alias+' · '+c.id+'</h2><small>'+country(c)+' · '+t('注册于 ','Joined ')+c.joined+'</small></div>'+chip(tiers()[c.tier],'blue')+'</div>'+
    '<div class="cx-phone">'+icon('lock',15)+'<span>••• •••• '+c.tail+'</span>'+t('仅显示虚构尾号','Synthetic last four')+'</div></div>'+
   '<div class="cx-title between"><b>'+t('订单记录','Order history')+' · '+c.orders.length+'</b><small>'+t('下单总额','Gross')+' ¥'+sum(c)+'</small></div>'+list+'</section>';
 }
 function results(){
  const a=filtered(),max=Math.max(1,Math.ceil(a.length/n));pageNum=Math.max(0,Math.min(pageNum,max-1));
  const slice=a.slice(pageNum*n,(pageNum+1)*n);
  const active=slice.find(c=>c.id===focusId)||slice[0];focusId=active?.id;
  const list=slice.map(c=>{
   const last=c.orders[0],selected=c.id===focusId;
   return B('select','<span class="flex">'+glyph(c)+'<span><b>'+c.alias+'</b><small>'+c.id+'</small></span></span><span>'+country(c)+'<small>'+tiers()[c.tier]+'</small></span><span class="cx-order-n">'+c.orders.length+'<small>¥'+sum(c)+'</small></span><span>'+chip(states()[last.state],styles[last.state])+'<small>'+last.date+'</small></span>'+icon('right',16),'',c.id,'cx-row'+(selected?' on':''),'aria-pressed="'+selected+'"')
  }).join('');
  const pager=B('prev',t('上页','Prev'),'',-1,'btn mini',pageNum?'':'disabled')+'<span>'+(pageNum+1)+' / '+max+'</span>'+B('next',t('下页','Next'),'',1,'btn mini',pageNum+1<max?'':'disabled');
  return a.length?'<div class="cx-layout"><section class="card cx-list"><div class="cx-row cx-caption"><span>'+t('客户','Customer')+'</span><span>'+t('城市 / 会员','City / tier')+'</span><span class="cx-order-n">'+t('订单 / 金额','Orders / gross')+'</span><span>'+t('最新一单','Latest order')+'</span></div>'+list+'<div class="cardfoot between"><small>'+a.length+t(' 位客户',' matches')+'</small><div class="flex">'+pager+'</div></div></section>'+detail(active)+'</div>':
   '<div class="card empty">'+t('没有匹配的客户。','No matching customers.')+' '+B('reset',t('重置','Reset'))+'</div>'
 }
 async function sync(){
  if(loading)return;
  loading=true;failed=false;
  try{
   const res=await fetch('/api/shop',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
   if([401,403].includes(res.status)){location.replace('/admin/customers');return}
   if(!res.ok)throw Error();
   const data=await res.json();
   if(!data.synthetic||!Array.isArray(data.customers)||data.customers.length!==72||/[<>&]/.test(JSON.stringify(data.customers)))throw Error();
   rows.splice(0,rows.length,...data.customers);
  }catch{failed=true}
  finally{loading=false;if(document.getElementById('cx-remote'))render()}
 }
 function page(){
  if(remote&&!rows.length){
   if(!failed&&!loading)sync();
   return '<div id="cx-remote">'+intro(t('模拟客户库','Sample customers'),failed?t('暂时无法读取客户库，请稍后重试。','Directory unavailable. Please retry.'):t('正在读取脱敏数据…','Loading masked records…'),failed?B('reload',t('重试','Retry')):'')+'</div>'
  }
  return intro(t('模拟客户库','Sample customers'),remote?(location.hostname==='127.0.0.1'?t('本机样本 · 只读','Local fixture · Read only'):t('管理员只读 · 云端合成数据，刷新查看最新售后状态。','Cloud database · Masked synthetic samples. Refresh to see changes.')):t('虚构店铺 · 2026-12-18 快照。公开展示的字段均为合成样本，不对应真实用户。','Fictional store · 18 Dec 2026. All displayed records are synthetic.'),(remote?B('reload',t('刷新','Refresh')):'')+B('help',t('数据边界','Data scope'),'lock')+B('load',t('用 30 张工单做实验','Use 30 tickets'),'list','','btn primary'))+
    '<div class="cx">'+summary()+'<div class="cx-controls"><label>'+icon('filter',18)+'<input id="cx-query" type="search" autocomplete="off" maxlength="64" aria-label="'+t('查找客户','Search customers')+'" placeholder="'+t('搜索姓氏、城市、客户号、尾号、订单或工单号','Search surname, city, ID, last four, order or ticket')+'" value="'+esc(query)+'"></label>'+
    '<select aria-label="'+t('筛选客户','Filter customers')+'" id="cx-filter">'+options(labels(),filter)+'</select>'+B('reset',t('重置','Reset'),'clock','','textbtn')+'</div><div id="cx-results">'+results()+'</div></div>';
 }
 function help(){
  show(t('数据边界','Data scope'),'<p>'+t('这是一家虚构店铺的只读快照。点击客户可查看该客户的全部订单，退款订单计入下单总额。筛选按所有订单匹配，列表状态只显示最新一单。','Read-only simulated store. Gross includes refunds. Filters and search check all orders; the list shows the most recent order.')+'</p><p>'+t('页面仅含代号、模拟姓氏、虚构尾号、城市、会员、订单和售后资料，不含这批客户的完整姓名、邮箱、电话或详细地址。在线客户库仅对管理员开放。','This directory contains masked sample fields only. Full names, emails, phone numbers and street addresses from the fixture are not in the page.')+'</p><p>'+t('工单实验加载整批 30 张记录，不受筛选影响。使用客户号做本地去重，站主中心只读取四类汇总。编辑实验不改变原始快照。','The lab loads all 30 returns regardless of filters. Customer IDs support local matching. Only counts reach the site console. Edits do not modify this snapshot.')+'</p>',bottom('',btn('close',t('关闭','Close'),'btn primary')))
 }
 function refresh(){const box=document.getElementById('cx-results');if(box)box.innerHTML=results()}
 if(typeof document!=='undefined') document.addEventListener('input',e=>{if(e.target.id==='cx-query'){query=e.target.value;pageNum=0;focusId=null;refresh()}});
 function change(el){filter=el.value;pageNum=0;focusId=null;refresh()}
 function act(a,v){
  if(a==='reload'){failed=false;rows.length=0;render();return}
  if(a==='load'){load();return}
  if(a==='help'){help();return}
  if(a==='reset'){query='';filter='all';pageNum=0;focusId=null;render();return}
  if(a==='select'){focusId=v}
  else if(a==='prev'||a==='next'){pageNum+=Number(v);focusId=null}
  refresh();
  if(window.innerWidth<=840)document.querySelector(a==='select'?'.cx-profile':'.cx-controls')?.scrollIntoView({block:'start'});
 }
 return {tickets,page,help,act,change};
};
})(globalThis);
