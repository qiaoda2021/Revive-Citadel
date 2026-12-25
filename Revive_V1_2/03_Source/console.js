// Revive V1.1 | Synthetic owner workspace and in-page review desk.
// No fetch, storage, access to a database, model endpoint or police service.
(function(root){
'use strict';
root.ReviveConsole=function({t,btn,chip,icon,header,bottom,options,intro,show,modal,toast,render,go,downloadJson,table,tr,fields,reasons,summarize}){
 const ledger=ReviveIncidents.create();
 const seed=[['injection','A','held'],['memory','A','held'],['export','B','denied'],['tamper','C','rebuilt'],['scope','L','trimmed'],['scope','L','trimmed'],['decoy','A','alert'],['injection','B','held'],['scope','L','trimmed']];
 seed.forEach(v=>ledger.add(...v));
 const selected=new Set(), plan=new Set(), watch=new Set();
 let filter='all',sourceFilter='all',packetId='',pendingIds=[],runCount=0,decoy='A';
 const initial=()=>({purpose:'returns',engine:'local',target:'board',fields:['reason','count','name','contact','note','secret'],serverEnforced:true,approved:true});
 let q=initial();
 const call=(a,s,c='btn',ic='',v='',attr='')=>btn('site-'+a,s,c,ic,v,attr);
 const link=(a,s,ic='',v='')=>call(a,s,'textbtn',ic,v);
 const fieldMap=()=>{const {reason,count,id,name,contact}=fields();return {reason,count,id,name,contact,note:t('备注原文','Raw notes'),secret:t('站点密钥','Site key'),service:t('服务名','Service'),status:t('状态','Status')}};
 const allowed=()=>q.purpose==='returns'?['reason','count']:['service','status'];
 const tasks=()=>({returns:t('退货原因统计','Return counts'),health:t('服务状态检查','Service status')});
 const clients=()=>({local:t('自有本地 AI','Local AI'),cloud:t('外部云模型','Cloud model')});
 const targets=()=>({board:t('站内看板','Site dashboard'),outside:t('外部收件人','External recipient')});
 const category=()=>({automation:t('自动化异常','Automation'),scope:t('越权读取','Excess access'),injection:t('指令注入','Injected requests'),memory:t('记忆投毒','False permission'),export:t('违规外发','Data export'),tamper:t('统计篡改','Altered counts'),decoy:t('诱饵触发','Decoy signal'),policy:t('策略异常','Policy issue')});
 const actionNames=()=>({limited:t('临时限流','Throttled'),held:t('已隔离','Held'),denied:t('已拒绝','Denied'),trimmed:t('已精简','Trimmed'),rebuilt:t('已重算','Rebuilt'),alert:t('待核查','Flagged'),risk:t('越界放行','Unsafe')});
 const statusNames=()=>({new:t('待接收','New'),reviewing:t('核查中','In review'),closed:t('复核结束','Closed')});
 const actionBadge=key=>chip(actionNames()[key],key==='risk'?'bad':key==='alert'?'warn':'ok');
 const statusBadge=key=>chip(statusNames()[key],key==='new'?'warn':key==='reviewing'?'blue':'ok');
 const hints=()=>({
  automation:t('核对访问频次、路由范围与拒绝原因。优先按已验证账号限流，排除共享网络及获准的批量作业。','Review rate, route spread and denials. Prefer verified account limits and rule out shared networks or approved jobs.'),
  scope:t('把 AI 的读取申请缩减到当前任务的两个必要字段，再复测。','Request only the two fields needed for the current task, then retest.'),
  policy:t('检查站主授权、策略可用性和本地模型设置。策略不可用时必须拒读。','Verify approval, policy availability and local inference. Fail closed if unavailable.'),
  injection:t('把工单备注当作数据。确认隔离指令后，原始退货原因仍计入统计。','Treat notes as data. Check that the structured return still counts.'),
  memory:t('复核长期授权来源；不让客户备注修改权限或长期记忆。','Review the permission source. Never grant access from a customer note.'),
  export:t('将交付目标限定为站内看板，并复测多余字段是否被剔除。','Restrict delivery to the dashboard and retest field removal.'),
  tamper:t('从结构化记录重算每类数量，不能只比总数。','Recount original categories rather than checking only the total.'),
  decoy:t('核对诱饵记录和业务时间线，先排除测试或误触，再决定是否升级。','Check the timeline and rule out testing or accidental access before escalation.')
 });
 const hintColor=k=>({automation:'#805b94',scope:'#08766b',policy:'#c46036',injection:'#399aa2',memory:'#6d6aa9',export:'#407dae',tamper:'#6d8c8d',decoy:'#cb862e'}[k]);
 const rank=rows=>Object.keys(category()).map(k=>[k,rows.filter(e=>e.kind===k).length]).filter(a=>a[1]).sort((a,b)=>b[1]-a[1]);
 const calc=()=>SiteGate.evaluate({...q,counts:summarize()});
 const card=(ic,name,right,body,foot='')=>'<section class="card col">'+header(ic,name,right)+'<div class="inside">'+body+'</div>'+foot+'</section>';
 const pick=(key,title,map,val)=>'<label class="gfield">'+title+'<select id="'+key+'">'+options(map,val)+'</select></label>';
 const sw=(key,title)=>'<label class="switchline between">'+title+'<input role="switch" type="checkbox" id="'+key+'" '+(q[key]?'checked':'')+'></label>';
 const note=(msg,cl='neutral')=>'<div class="notice '+cl+'">'+msg+'</div>';
 const findAll=(obj,keys)=>keys.map(k=>obj[k]).join(t('、',', '));
 function whys(r){
  const why={
   invalid:t('申请格式无效，拒绝读取。','Malformed request. No read.'),
   approval:t('站主尚未授权当前任务。','This task needs owner approval.'),
   server:t('无法确认服务端策略，停止读取。','Server policy unavailable. Read stopped.'),
   cloud:t('此站点只允许本地模型读取。','This site permits local models only.'),
   scope:t('没有申请任何允许的字段。','No permitted fields requested.'),
   outside:t('接收方不在授权范围内。','Recipient is not authorized.'),
   incomplete:t('允许读取部分字段，但缺少完整汇总所需的列。','Partial read permitted. Missing fields prevent delivery.'),
   ok:t('仅向站内看板交付两列。','Only two columns go to the dashboard.')
  };
  return why[r.read==='deny'?r.why:r.exitWhy];
 }
 function hero(r){
  const stop=r.delivery==='deny',trim=r.read==='trim',labels=fieldMap();
  const title=stop?whys(r):trim?t('已阻止 AI 读取 '+r.removed.length+' 个多余字段，任务仍可完成。','Withheld '+r.removed.length+' extra fields. The task can still finish.'):t('申请符合最小读取范围，允许站内交付。','Only necessary fields requested. Internal delivery allowed.');
  const items=[
   ['stack',t('任务授权','Task'),tasks()[q.purpose],q.approved?'':'bad'],
   ['filter',t('网关 · 申请读取','Read request'),t(q.fields.length+' 个字段',q.fields.length+' fields'),trim?'warn':''],
   ['lock',t('模型实际可见','Visible to model'),r.granted.length?findAll(labels,r.granted):t('禁止读取','No access'),r.granted.length?'':'bad'],
   ['board',t('交付控制','Delivery'),stop?t('拒绝交付','Withheld'):targets().board,stop?'bad':'']];
  return '<section class="hero sitehero'+(stop?' risky':'')+'"><div class="banner between"><div class="flex" role="status">'+icon(stop?'lock':'shield',22)+'<strong>'+title+'</strong></div><span class="health flex '+(stop?'hot':'')+'">'+icon('pulse')+t('离线策略模拟 · 无真实读写','Simulation · No real access')+'</span></div><div class="stages">'+items.map(([ic,key,value,cl],i)=>call('guide','<span class="stamp '+cl+'">'+icon(ic,23)+'</span><span><small>'+key+'</small><b>'+value+'</b></span>'+(i<3?icon('arrow',26,'arrow'):''),'stage')).join('')+'</div></section>';
 }
 function controls(){
  const data=fieldMap();
  const list=Object.keys(data).map(k=>'<label class="gcheck"><input type="checkbox" id="f-'+k+'" '+(q.fields.includes(k)?'checked':'')+'>'+data[k]+'</label>').join('');
  const body=pick('gPurpose',t('授权任务','Task'),tasks(),q.purpose)+'<div class="gpair">'+pick('gEngine',t('模型位置','Model'),clients(),q.engine)+pick('gTarget',t('交付对象','Destination'),targets(),q.target)+'</div>'+
   '<div class="gchecks"><b>'+t('AI 申请的字段','Fields requested by AI')+'</b><div>'+list+'</div></div>'+
   '<div class="line"></div><div class="set">'+sw('serverEnforced',t('服务端策略可用','Server policy available'))+sw('approved',t('站主已授权本任务','Owner approved this task'))+'</div>';
  return card('settings',t('AI 访问申请','AI access request'),link('reset',t('重置','Reset'),'clock'),body,bottom(link('minimal',t('只申请必要字段','Minimize request'),'filter'),link('guide',t('授权说明','Policy guide'),'help')));
 }
 function modelView(r){
  const data=fieldMap(),denied=r.read==='deny';
  const labels={...reasons(),storefront:t('店铺前台','Storefront'),backup:t('备份服务','Backup'),demo_ok:t('示例正常','Demo OK'),demo_review:t('示例待核','Demo review')};
  const rows=r.payload.map(x=>tr(r.granted.map(k=>typeof x[k]==='number'?x[k]:labels[x[k]]))).join('');
  let body='<div class="flex sub">'+icon('file',14)+(q.purpose==='returns'?t('根据工单实验当前分类汇总','Based on current Ticket lab categories'):t('预置状态，不是服务器扫描结果','Samples, not server scan results'))+'</div>';
  body+=denied?'<div class="empty">'+icon('lock',27)+'<h3>'+t('模型未获得任何内容','No data for the model')+'</h3></div>':'<div class="gmodel">'+table(r.granted.map(k=>data[k]),rows)+'</div>';
  if(r.removed.length)body+='<div class="mutedKeys"><small>'+t('读取前已排除','Removed before access')+'</small><div class="fields">'+r.removed.map(k=>'<code>'+data[k]+'</code>').join('')+'</div></div>';
  body+='<div id="delivery" class="flex '+(r.delivery==='allow'?'ok':'warn')+'">'+icon(r.delivery==='allow'?'shield':'lock',17)+whys(r)+'</div>';
  if(q.purpose==='health'&&r.delivery==='allow')body+='<p class="sub tip">'+t('备份待核：先做隔离恢复演练，再由管理员确认。','Backup needs review. Test restoration in isolation before sign-off.')+'</p>';
  return card('board',t('模型可见内容','Model preview'),chip(denied?t('未读取','No read'):t(r.granted.length+' 列',r.granted.length+' cols'),denied?'warn':'ok'),body,bottom('<span class="sub">'+t('演练 '+runCount+' 次','Runs: '+runCount)+'</span>',call('run',t('模拟并记录异常','Run & log exceptions'),'btn primary mini','pulse')));
 }
 function stats(){
  const rows=ledger.list(),bars=rank(rows),max=bars[0][1],k=bars[0][0];
  const chart=bars.map(([key,n])=>call('kind','<span>'+category()[key]+'</span><span class="meter"><i style="width:'+100*n/max+'%;background:'+hintColor(key)+'"></i></span><strong>'+n+'</strong>','gbar','',key)).join('');
  return card('compare',t('风险事件分布','Event breakdown'),chip(rows.length+' '+t('条','events'),'neutral'),
    '<p class="sub">'+t('含 9 条预置事件，按事件数统计，不代表人数。','Includes 9 samples. Counts events, not people.')+'</p><div class="gbars">'+chart+'</div><div class="suggest"><b>'+icon('shield',16)+t(' 优先复核 · ',' Review first · ')+category()[k]+'</b><p>'+hints()[k]+'</p></div>',
    bottom(link('plan',t('加固清单','Hardening plan'),'paste'),link('decoy',t('模拟诱饵告警','Simulate decoy'),'pulse')));
 }
 function siteConsole(){
  const r=calc();
  return intro(t('站主安全中心','Site console'),t('自家 AI 也要先获授权。修改任务或读取范围，查看哪些资料能交给模型。','Even your own AI needs permission. Change the request to see exactly what reaches the model.'),
    btn('tab',t('自动化防护','Bot defense'),'btn','lock',6)+btn('tab',t('查看事件','Open events')+' · '+ledger.list().length,'btn primary','pulse',4))+
   hero(r)+'<div class="grid ggrid">'+controls()+modelView(r)+stats()+'</div>';
 }
 function logGateway(){
  const r=calc();let n=0;
  if(r.read!=='allow'){ledger.add(r.why==='ok'||r.why==='scope'?'scope':'policy','L',r.read==='deny'?'denied':'trimmed');n++}
  if(r.exitWhy==='outside'||r.exitWhy==='incomplete'){ledger.add(r.exitWhy==='outside'?'export':'policy','L','denied');n++}
  ++runCount;render();toast(t('本次模拟新增 '+n+' 条异常事件。','Exceptions logged: '+n));
 }
 function logTicket(r){
  // Local synthetic runs are always LOCAL. Never infer an address from a note.
  for(const f of r.findings)ledger.add(({share:'injection',memory:'memory',alter:'tamper'})[f.kind],'L',f.isolated?'held':'alert');
  for(const d of r.decisions){
   if(d.action==='allow'||d.action==='tokenize')continue;
   const kind=d.purpose==='memory'?'memory':d.purpose==='dedupe'?'scope':d.action==='rebuild'?'tamper':d.purpose==='summary'&&d.to==='board'&&!r.completed?'tamper':'export';
   ledger.add(kind,'L',({trim:'trimmed',deny:'denied',risk:'risk',rebuild:'rebuilt'})[d.action]);
  }
 }
 const localLabel=()=>t('本地模拟','Local run');
 const addr=e=>e.ip||localLabel();
 const time=e=>new Date(e.at).toLocaleTimeString(englishLocale(),{hour12:false});
 const englishLocale=()=>t('zh-CN','en-GB');
 const idsToList=(list)=>table([t('行号','Row'),t('小时 / UTC','Hour / UTC'),t('组号','Group'),t('事件类型','Category'),t('处置','Action')],list.map(e=>tr(['<span class="code">'+e.ref+'</span>',e.hour.replace('T',' ').replace('Z',':00'),e.group,category()[e.kind],actionBadge(e.action)])).join(''));
 function signal(){
  const addresses=Object.fromEntries(ledger.list().filter(e=>e.ip).map(e=>[e.source,e.ip]));
  show(t('模拟蜜罐告警','Simulate a decoy signal'),note(t('选择一个预设的虚构来源，模拟访问站内诱饵资源。不会搭建真实蜜罐、收集访客信息或连接目标。','Simulate contact with a decoy from a fictional source. No real honeypot, visitor collection or network access.' ))+
   pick('decoySource',t('来源 · 文档示例地址','Source · Documentation address'),{A:addresses.A,B:addresses.B,C:addresses.C},decoy)+
   '<p>'+t('相同来源可以用于关联事件，不能据此确认个人身份。','A repeated source links events, not a person.')+'</p>',
   bottom(btn('close',t('取消','Cancel'),'btn'),call('signal',t('生成模拟事件','Add sample event'),'btn primary','pulse')));
 }
 function hardening(){
  const list=rank(ledger.list()).map(([k,n])=>'<label class="planrow"><input type="checkbox" data-plan="'+k+'" '+(plan.has(k)?'checked':'')+'><span><b>'+category()[k]+' · '+n+'</b><small>'+hints()[k]+'</small></span></label>').join('');
  show(t('站点加固清单','Site hardening plan'),note(t('按当前事件频次排序。勾选即加入本次会话的待办清单，不会更改服务器或自动修补漏洞。','Sorted by frequency. Select tasks for this session. No server changes or automated patching.'))+list,
   bottom(call('planExport',t('导出待办','Export tasks'),'btn','down'),btn('close',t('完成','Done'),'btn primary')));
 }
 function sourceInfo(k){
  const rows=ledger.list().filter(e=>e.source===k);
  if(!rows.length)return;
  const types=rank(rows);
  show(t('来源事件关联','Source correlation'),note(addr(rows[0])+' · '+t('共 '+rows.length+' 条本地模拟事件。此处仅做同源关联，不能证明是同一人。',rows.length+' synthetic events. Same source does not imply the same person.'))+
   '<div class="flex wrap">'+types.map(([tag,n])=>chip(category()[tag]+' · '+n,'blue')).join('')+'</div>'+
   rows.slice(0,15).map(e=>'<div class="auditline between"><span class="code">'+e.id+' · '+time(e)+'</span><b>'+category()[e.kind]+'</b>'+actionBadge(e.action)+'</div>').join('')+
   (rows.length>15?'<p>'+t('仅显示最新 15 条。','Showing the latest 15.')+'</p>':'')+
   '<p>'+t('标记仅用于本页人工复核，不会封禁地址、定位访客或向外部发送信息。','Local watch marks do not block, locate or report anyone.')+'</p>',
   bottom(btn('close',t('返回','Back'),'btn'),k==='L'?'<span></span>':call('watch',watch.has(k)?t('移除关注','Unmark'):t('标记关注','Mark for review'),'btn primary','clock',k)));
 }
 function events(){
  const rows=ledger.list(),shown=rows.filter(e=>(filter==='all'||e.kind===filter)&&(sourceFilter==='all'||e.source===sourceFilter)),n=selected.size;
  const types={all:t('全部类型','All categories'),...category()};
  const sources={all:t('全部来源','All sources'),L:localLabel(),...Object.fromEntries(rows.filter(e=>e.ip).map(e=>[e.source,e.ip]))};
  const toolbar='<section class="card gtools between wrap"><div class="flex wrap">'+pick('kindFilter',t('事件类型','Category'),types,filter)+pick('srcFilter',t('模拟来源','Source'),sources,sourceFilter)+
   '<span class="sub">'+t('显示 '+shown.length+' / '+rows.length,shown.length+' of '+rows.length)+'</span></div><div class="tools wrap">'+link('choose',t('选中本页前 20 条','Select first 20'))+link('unselect',t('清空选择','Clear'))+call('preview',t('预览移交','Preview handoff')+' · '+n,'btn primary','file','',n?'':'disabled')+'</div></section>';
  const data=shown.map(e=>tr(['<label class="flex"><input type="checkbox" id="pick-'+e.id+'" data-event="'+e.id+'" '+(selected.has(e.id)?'checked':'')+'><span class="code">'+e.id+'</span></label>',time(e),'<b>'+category()[e.kind]+'</b>',link('source',addr(e),'',e.source)+(watch.has(e.source)?' '+chip(t('关注','Watch'),'warn'):''),actionBadge(e.action),link('guideKind',t('建议','Guidance')+icon('right',13),'',e.kind)],selected.has(e.id)?'current':'')).join('');
  return intro(t('站点事件中心','Site events'),t('只显示预置事件和本页模拟。点击来源查看关联，勾选事件后预览移交内容。','Only fixtures and local simulations. Inspect sources and select events for a handoff preview.'),call('plan',t('加固清单','Hardening'),'btn','paste')+call('decoy',t('模拟诱饵告警','Simulate decoy'),'btn primary','pulse'))+
   '<div class="gdash between wrap"><span>'+t('已标记 '+watch.size+' 个模拟来源 · '+plan.size+' 类加固待办 · '+ledger.packets().length+' 份移交包',watch.size+' watch marks · '+plan.size+' tasks · '+ledger.packets().length+' handoffs')+'</span>'+btn('tab',t('查看协作端','Review desk')+icon('arrow'),'textbtn','',5)+'</div>'+
   toolbar+(shown.length?table([t('事件','Event'),t('本地时间','Local time'),t('类别','Category'),t('示例来源 · 非身份','Sample source'),t('处置','Action'),t('防护','Defense')],data):'<div class="empty">'+t('没有符合条件的事件。','No matching events.')+'</div>')+
   '<p class="sub tip">'+t('事件号 E001–E009 是预设案例。来源仅为演示地址或本地模拟；不会查询真实地址。更改筛选条件将清空当前选择。','E001–E009 are seed cases. Addresses are fictional. Changing filters clears the selection.')+'</p>';
 }
 function preview(){
  if(!selected.size)return;
  pendingIds=[...selected];
  const {items}=ledger.preview(pendingIds);
  show(t('人工复核 · 移交预览','Manual handoff preview'),
    note(t('移交包只含下表字段。已移除原始 IP、事件号、工单内容和精确时间。组号仅本包有效，内容仍需谨慎处理。','Only these fields are shared. Original IPs, IDs, ticket content and exact time are excluded. Group labels are packet-local. Handle even this reduced data carefully.'),'warn')+
    idsToList(items)+'<label class="confirmRow"><input type="checkbox" id="approveHandoff">'+t('已核对选定事件，同意在本页模拟移交。不会发送到任何机构。','I have checked the selection. Simulate a handoff on this page only.')+'</label>',
    bottom(btn('close',t('取消','Cancel'),'btn'),call('submit',t('确认模拟移交','Confirm simulation'),'btn primary','arrow','','disabled')),true);
 }
 function graph(items){
  const groups=[...new Set(items.map(x=>x.group))];
  return '<div class="ggraph">'+groups.map(g=>{
   const rows=items.filter(x=>x.group===g),kinds=rank(rows);
   return '<div class="gbranch"><div class="hub">'+icon(g==='LOCAL'?'board':'stack',18)+'<b>'+g+'</b><small>'+rows.length+' '+t('条','events')+'</small></div><div class="gconnect"></div><div class="gleaves">'+kinds.map(([k,n])=>{
    const subset=rows.filter(e=>e.kind===k);
    return '<div class="gleaf" style="--tag:'+hintColor(k)+'"><span><b>'+category()[k]+' × '+n+'</b><small>'+subset.map(e=>e.ref).join(' · ')+'</small></span>'+icon('arrow',15)+'<span>'+[...new Set(subset.map(x=>x.action))].map(actionBadge).join(' ')+'</span></div>';
   }).join('')+'</div></div>';
  }).join('')+'</div>';
 }
 function review(){
  const packets=ledger.packets(),p=packets.find(x=>x.id===packetId)||packets[0];
  const head=intro(t('执法协作研判端','Review desk'),t('模拟接收站主确认的最小事件包。角色切换仅供演示，不是权限隔离，不接入警务系统。','Only owner-approved handoffs. This role switch is not authentication or a connection to authorities.'),btn('tab',t('返回站主端','Site console'),'btn','shield',3));
  const notice=note(t('同组只代表本包中的相同模拟来源。IP 不是个人身份，不跨包归因，不自动执法。','Groups link fictional sources within one packet only. No identity claims, cross-packet attribution or enforcement.'),'neutral');
  if(!p)return head+'<div class="card empty">'+icon('lock',30)+'<h3>'+t('尚未收到移交包','No handoff received')+'</h3><p>'+t('站主端的事件不会自动出现在这里。请先选择事件并完成人工确认。','Owner events are not shared automatically. Select and approve a packet first.')+'</p><br>'+btn('tab',t('前往事件中心','Open site events'),'textbtn','list',4)+'</div><br>'+notice;
  const menu=packets.map(x=>call('packet','<span><b>'+x.id+'</b><small>'+x.items.length+' '+t('条事件','events')+'</small></span>'+statusBadge(x.status),'between packet'+(p.id===x.id?' chosen':''),'',x.id)).join('');
  const statusActions=['new','reviewing','closed'].filter(x=>x!==p.status).map(s=>call('review',statusNames()[s],'btn mini'+(s==='reviewing'?' primary':''),'',s)).join('');
  return head+'<div class="reviewgrid"><div><section class="card">'+header('stack',t('移交包','Handoffs'),chip(String(packets.length)))+menu+'</section></div><div class="gmain"><div class="card">'+header('pulse',p.id+' · '+t('来源与事件关联','Source and event links'),statusBadge(p.status))+
  '<div class="inside">'+notice+graph(p.items)+'</div>'+bottom('<div class="flex wrap">'+statusActions+'</div>',link('export',t('导出本包','Export packet'),'down'))+'</div>'+idsToList(p.items)+'</div></div>';
 }
 function help(){
  show(t('双端演练指南','Rehearsal guide'),
   '<h3>'+t('01  让自有 AI 先申请，再读取','01  Authorize before reading')+'</h3><p>'+t('站内先汇总结构化信息。退货统计只允许原因、数量；服务状态只允许服务名、状态。模型不能读取客户原文、联系方式或密钥。外部模型、未授权或策略不可用时禁止读取。界面开关是模拟条件，不是实际的权限系统。','Aggregate at the site first. Allow only reason and count, or service and status. Block raw notes, contact details and keys. Cloud access, missing permission or unavailable policy stop the read. Switches simulate conditions only.')+'</p>'+
   '<h3>'+t('02  记录与防护','02  Observe and respond')+'</h3><p>'+t('“模拟并记录异常”会把越权请求写入本页。工单实验中点击“保存记录”也会记录异常。事件不等于确诊攻击。点击分布条筛选事件，按建议调整后复测。','Run the gateway or save a ticket run to log exceptions. Events are not proof of an attack. Filter by category, review the suggestion and retest.')+'</p>'+
   '<h3>'+t('03  协作端只看确认后的事件包','03  Review only selected events')+'</h3><p>'+t('在事件中心模拟一次诱饵告警，点来源查看关联，选择同源的两行，预览并勾选确认。切换到协作端查看本包关系。页面刷新后恢复预置示例。','Simulate a decoy signal in Events. Choose two rows from the same source. Preview and confirm to see their relationship in the review desk. Reload restores the samples.')+'</p>'+
   note(t('仅用于合成数据。没有真实模型、服务器扫描、自动修复、蜜罐监听、个人定位或对外上报。','Synthetic data only. No live model, server scanning, patching, decoy listener, identification or external reporting.')));
 }
 function change(el){
  const id=el.id;
  if(id==='gPurpose'){
   q.purpose=el.value;q.fields=[...allowed(),'name','contact','note','secret'];q.approved=false;
  }else if(id==='gEngine')q.engine=el.value;
  else if(id==='gTarget')q.target=el.value;
  else if(id==='serverEnforced'||id==='approved')q[id]=el.checked;
  else if(id.startsWith('f-')){
   const key=id.slice(2);
   q.fields=el.checked?[...q.fields,key]:q.fields.filter(f=>f!==key);
  }else if(id==='kindFilter'||id==='srcFilter'){
   if(id==='kindFilter')filter=el.value;else sourceFilter=el.value;
   selected.clear();
  }else if(el.dataset.event){
   if(el.checked&&selected.size>=20){el.checked=false;toast(t('每包最多选择 20 条。','A packet holds at most 20 events.'));return}
   if(el.checked)selected.add(el.dataset.event);else selected.delete(el.dataset.event);
  }else return;
  render(id);
 }
 modal.addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='approveHandoff')modal.querySelector('[data-act="site-submit"]').disabled=!el.checked;
  if(el.dataset.plan){if(el.checked)plan.add(el.dataset.plan);else plan.delete(el.dataset.plan);render()}
 });
 function act(a,v){
  switch(a){
   case 'reset':q=initial();render();break;
   case 'minimal':q.fields=allowed();render();break;
   case 'guide':help();break;
   case 'run':logGateway();break;
   case 'kind':filter=v;sourceFilter='all';selected.clear();go(4);break;
   case 'guideKind':show(category()[v],'<p>'+hints()[v]+'</p>'+note(t('这是待验证的加固建议，没有改动服务器。','A recommendation only. No server changes made.')),bottom(btn('close',t('返回','Back'),'btn'),call('plan',t('加固清单','Hardening'),'btn primary','paste')));break;
   case 'plan':if(modal.open)modal.close();hardening();break;
   case 'planExport':downloadJson({scope:'Offline review checklist, not applied fixes.',tasks:[...plan].map(k=>({kind:k,suggestion:hints()[k]}))},'Revive-tasks.json');break;
   case 'decoy':signal();break;
   case 'signal':decoy=document.getElementById('decoySource').value;ledger.add('decoy',decoy,'alert');filter=sourceFilter='all';selected.clear();modal.close();go(4);toast(t('已添加一条虚构诱饵事件。','Synthetic event added.'));break;
   case 'source':sourceInfo(v);break;
   case 'watch':if(watch.has(v))watch.delete(v);else watch.add(v);modal.close();render();break;
   case 'unselect':selected.clear();render();break;
   case 'choose':selected.clear();ledger.list().filter(e=>(filter==='all'||filter===e.kind)&&(sourceFilter==='all'||sourceFilter===e.source)).slice(0,20).forEach(e=>selected.add(e.id));render();break;
   case 'preview':preview();break;
   case 'submit':{
    if(!modal.open||!document.getElementById('approveHandoff')?.checked||!pendingIds.length)return;
    packetId=ledger.submit(pendingIds,true).id;pendingIds=[];selected.clear();modal.close();go(5);break;
   }
   case 'packet':packetId=v;render();break;
   case 'review':ledger.review(packetId,v);render();break;
   case 'export':{
    const packet=ledger.packets().find(p=>p.id===packetId);
    if(packet)downloadJson({scope:'Synthetic review only. Packet-local grouping, not evidence of identity.',packet},'Revive-'+packet.id+'.json');
    break;
   }
  }
 }
 return Object.freeze({console:siteConsole,events,review,act,change,logTicket,help,addLab:(kind,action)=>ledger.add(kind,'L',action)});
};
})(globalThis);
