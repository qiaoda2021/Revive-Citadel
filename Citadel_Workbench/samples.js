// Public fixtures only. Keep this batch independent of the editable lab and local activity.
function SampleTickets(ui){
 'use strict';
 const {b,ico,head,tag}=ui;
 const batch='RV-1226';
 const items={
   coat:['轻薄外套','Light jacket'],cup:['陶瓷杯','Ceramic mug'],bag:['帆布包','Canvas tote'],
   lamp:['阅读灯','Reading lamp'],tee:['棉质短袖','Cotton tee'],shoes:['跑鞋','Running shoes']
 };
 const states={pending:['待处理','Pending'],active:['处理中','In progress'],closed:['已完成','Completed']};
 const fixtures=[
   ['001','8351',26,'01','coat',239,'size','pending'],
   ['002','8347',26,'02','cup',59.90,'damage','active'],
   ['003','8342',25,'03','bag',89,'wrong','closed'],
   ['004','8336',25,'04','lamp',169,'damage','pending'],
   ['005','8329',25,'05','tee',79,'size','active'],
   ['006','8318',24,'06','shoes',329,'wrong','closed'],
   ['007','8313',24,'07','bag',89,'other','pending'],
   ['008','8306',23,'01','cup',59.90,'wrong','closed'],
   ['009','8294',23,'08','shoes',329,'size','active'],
   ['010','8273',22,'09','lamp',169,'other','closed'],
   ['011','8250',21,'10','coat',239,'wrong','active'],
   ['012','8221',20,'02','tee',79,'size','pending']
 ].map(([id,order,day,buyer,item,amountCny,reason,status])=>({
   ticketId:batch+'-'+id,orderId:'ORD-'+order,date:'2026-12-'+day,customerId:'DEMO-'+buyer,
   item,amountCny,reason,status
 }));
 let query='',status='';
 const stateName=k=>t(...states[k]);
 function matching(){
   const term=query.trim().toLowerCase();
   return fixtures.filter(row=>!status||row.status===status).map(row=>({
     ...row,item:t(...items[row.item]),reason:reasons()[row.reason],status:stateName(row.status)
   })).filter(row=>[...Object.values(row),row.amountCny.toFixed(2)].some(value=>String(value).toLowerCase().includes(term)));
 }
 function results(rows){
   const count=t('显示 '+rows.length+' / '+fixtures.length+' 张工单',rows.length+' / '+fixtures.length+' tickets');
   const controls=['csv','json'].map(type=>b('sample-export',t('导出 ','Export ')+type.toUpperCase(),
     'wb-btn'+(type==='csv'?' main':''),'down',type,rows.length?'':'disabled')).join('');
   const intro='<div class="wb-between"><strong role="status">'+count+'</strong><div class="wb-actions">'+controls+'</div></div>';
   if(!rows.length)return intro+'<p class="wb-no-sample">'+t('没有匹配的工单。请换个关键词或清除筛选。','No matches. Try another search or clear filters.')+'</p>';
   const cols=[t('工单号 / 订单号','Ticket / Order'),t('商品 / 顾客代号','Item / Customer'),t('退货原因','Reason'),t('订单金额','Order total'),t('处理状态','Status')];
   const tones={[stateName('pending')]:'amber',[stateName('active')]:'blue',[stateName('closed')]:'jade'};
   const body=rows.map(r=>{
     return '<tr><td><strong>'+r.ticketId+'</strong><small>'+r.orderId+'</small></td>'+
       '<td>'+r.item+'<small>'+r.customerId+'</small></td><td>'+r.reason+'</td>'+
       '<td>¥'+r.amountCny.toFixed(2)+'</td><td>'+tag(r.status,tones[r.status])+'<small>'+r.date+'</small></td></tr>';
   }).join('');
   return intro+'<table aria-label="'+t('模拟售后工单','Sample return tickets')+'"><thead><tr>'+
     cols.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table>';
 }
 function page(title){
   const hint=t('搜工单号、订单号、商品或顾客代号','Ticket, order, item or customer ID');
   const choices={'':t('全部状态','All statuses')};
   for(const k of Object.keys(states))choices[k]=stateName(k);
   return head(title,tag(batch,'blue'),t('公开的虚构数据，与真实商城分开。仅导出当前筛选结果。','Public fictional data, separate from the store. Exports include only the matches.'))+
     '<section class="wb-card wb-samples"><div class="wb-sample-tools"><label>'+ico('find')+
     '<input type="search" id="wb-sample-query" autocomplete="off" maxlength="80" aria-label="'+hint+'" placeholder="'+hint+'" value="'+esc(query)+'"></label>'+
     '<select id="wb-sample-status" aria-label="'+t('处理状态','Status')+'">'+options(choices,status)+'</select>'+
     b('sample-reset',t('清除筛选','Clear filters'),'wb-link','reset')+'</div>'+
     '<div id="wb-sample-results">'+results(matching())+'</div></section>';
 }
 function refresh(){
   query=$('wb-sample-query').value;
   status=$('wb-sample-status').value;
   $('wb-sample-results').innerHTML=results(matching());
 }
 function clear(){
   $('wb-sample-query').value=$('wb-sample-status').value='';
   refresh();
   $('wb-sample-query').focus();
 }
 function exportRows(type){
   const rows=matching();
   if(!rows.length)return;
   const filename='Revive-demo-'+batch+'-'+rows.length;
   if(type==='json')return downloadJson({synthetic:true,batch,tickets:rows},filename+'.json');
   const titles=[t('模拟批次','Demo batch'),t('工单号','Ticket ID'),t('订单号','Order ID'),t('工单日期','Ticket date'),
     t('顾客代号','Customer ID'),t('商品','Item'),t('订单金额（元）','Amount (CNY)'),t('退货原因','Return reason'),t('处理状态','Status')];
   const values=rows.map(r=>[batch,r.ticketId,r.orderId,r.date,r.customerId,r.item,r.amountCny.toFixed(2),r.reason,r.status]);
   const csv=[titles,...values].map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(',')).join('\r\n');
   const a=document.createElement('a'),url=URL.createObjectURL(new Blob(['\ufeff',csv,'\r\n'],{type:'text/csv;charset=utf-8'}));
   a.href=url;a.download=filename+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 return {page,refresh,clear,exportRows};
}
