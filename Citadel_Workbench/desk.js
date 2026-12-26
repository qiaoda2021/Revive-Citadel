function Workbench(){
 'use strict';
 const key='revive.workspace.simulation.v1', live='https://39.109.58.35';
 const base=location.protocol==='file:'?live:'';
 const hashes=['tickets','compare','runs','gateway','events','review','defense','customers','check','send','','risks','traffic','memory','history','samples'];
 const $q=(s,p=document)=>p.querySelector(s), $all=(s,p=document)=>Array.from(p.querySelectorAll(s));
 let saved,lastStored,storageProblem='',slim=false,filter='open',needle='',returnFocus=null;
 try{
   lastStored=localStorage.getItem(key);
   if(lastStored!==null){
     try{saved=JSON.parse(lastStored)??false}catch{saved=false}
   }
 }catch{storageProblem='read'}
 const model=Desk.create(saved);
 const state=()=>model.state;
 const translate=txt=>english?deskEnglish(txt):txt;
 const get=id=>state().items.find(x=>x.id===id);
 const openItems=()=>state().items.filter(x=>!['accepted','dismissed','fixed'].includes(x.status));
 const activeRules=()=>state().memory.filter((v,i,l)=>l.findIndex(a=>a.id===v.id)===i);
 const pending=()=>openItems().filter(x=>x.status==='ready');
 const unresolved=()=>pending()[0]||openItems()[0];
 const nfmt=n=>n.toLocaleString('en-US');
 const names=()=>[t('批量检查退货单','Return tickets'),t('防护对照','Compare'),t('工单记录','Saved runs'),t('资料访问','Data access'),t('模拟事件','Events'),t('协作复核','Review'),t('访问回放','Replay'),t('客户','Customers'),t('内容检查','Check content'),t('发送前检查','Before sending'),t('安全总览','Overview'),t('风险与修复','Issues & fixes'),t('访问防护','Traffic'),t('业务记忆','Business rules'),t('操作记录','Activity'),t('模拟工单','Sample tickets')];
 const status=()=>({ready:t('待你确认','Your approval'),open:t('待处理','Open'),fixed:t('已修复','Fixed'),failed:t('需重修','Needs revision'),rollback:t('已撤回','Rolled back'),accepted:t('已接受风险','Accepted'),dismissed:t('误报','False alarm'),checked:t('已巡检','Reviewed')});
 const styles={ready:'amber',open:'blue',fixed:'jade',failed:'red',rollback:'red',dismissed:'gray',accepted:'gray'};
 Object.assign(paths,{
   home:'M3 10 12 3l9 7v10H3zM9 20v-7h6v7',
   panel:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2zM9 3v18',
   activity:'M2 12h4l4-9 4 17 4-10 2 2h2',
   site:'M4 11v10h16V11M2 8l2-5h16l2 5a3.33 3.33 0 0 1-6.66 0 3.34 3.34 0 0 1-6.68 0A3.33 3.33 0 0 1 2 8ZM9 21v-6h6v6',
   dna:'M3 3c11 0 6 18 18 18M21 3C9 3 14 21 3 21M6 4h12M9 8h6M9 16h6M6 20h12',
   arrowup:'M5 19 19 5M6 5h13v13',
   external:'M13 4H4v16h16v-8M14 3h7v7M21 3 11 13',
   bell:'M5 10a7 7 0 0 1 14 0c0 5 2 6 2 7H3c0-1 2-2 2-7M10 20q2 2 4 0',
   reset:'M3 5v6h6M3.5 10A9 9 0 1 1 5 18',
   scan:'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3M2 12h20M8 8h8m-8 8h8',
   risk:'M12 2 3 5v6q0 6 9 11 9-5 9-11V5L12 2ZM12 7v5m0 4h.01',
   branch:'M6 8v8m4-4h4q4 0 4-4M9 5a3 3 0 1 0-6 0 3 3 0 1 0 6 0M9 19a3 3 0 1 0-6 0 3 3 0 1 0 6 0M21 5a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
   menu:'M3 5h18M3 12h18M3 19h18',find:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
   more:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zm13 0v6m-3-3h6',
   star:'M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6',
   archive:'M4 8h16v12H4zM2 4h20v4H2zm7 8h6',
   book:'M12 6q-4-3-10-2v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
   ticket:'M6 3H4v18l4-2 4 2 4-2 4 2V3H6zM8 8h8m-8 4h6',
   heart:'M12 21 4 13C-2 6 7 0 12 6c5-6 14 0 8 7z',
   tag:'M3 3h9l10 10-9 9L3 12zM8 8h.01',
   tools:'M14 5q-3 3-1 6L3 19l2 2 9-9q7 2 7-7l-4 4-3-3 4-4q-2 0-4 3Z',
   print:'M6 7V3h12v4M6 17H3V8h18v9h-3M6 14h12v7H6zm11-3h.2'
 });
 const ico=(ic,size=18)=>icon(ic,size);
 const writes=new Set(['patrol','repair','retest','reopen','approve','accept','dismiss','undo','commit']);
 function b(act,title='',cls='wb-btn',ic='',v='',attrs=''){
   if(((model.full||model.invalid)&&writes.has(act))||(model.invalid&&act==='report'))attrs+=' disabled';
   return '<button type="button" class="'+cls+'" data-act="wb-'+act+'" data-v="'+v+'" '+attrs+'>'+(ic?ico(ic,cls.includes('wb-nav')?20:17):'')+title+'</button>';
 }
 const aria=txt=>'title="'+txt+'" aria-label="'+txt+'"';
 const tag=(txt,tone='gray')=>'<span class="wb-tag '+tone+'">'+txt+'</span>';
 const itemTag=x=>tag(status()[x.status],styles[x.status]);
 const storyIcon=id=>({order:'ticket',price:'tag',saved:'heart',notice:'bell',preview:'eye',site:'scan'}[id]);
 const goLink=(id,txt,cls='wb-link',ic='')=>b('nav',txt,cls,ic,id);
 const logo=brand.slice(0,brand.indexOf('<span>'));
 const badge=(n,label='')=>'<span class="wb-count">'+n+label+'</span>';
 const head=(text,actions='',desc='')=>'<div class="wb-heading"><div><h1 tabindex="-1">'+text+'</h1>'+(desc?'<p>'+desc+'</p>':'')+'</div><div class="wb-actions">'+actions+'</div></div>';
 const samplesView=SampleTickets({b,ico,head,tag});
 function sidebar(){
   const row=(i,ic)=>b('nav','<span>'+names()[i]+'</span>'+(i===11&&openItems().length?badge(openItems().length):''),'wb-nav'+(tab===i?' on':''),ic,i,aria(names()[i])+(tab===i?' aria-current="page"':''));
   return '<div class="wb-side-in">'+b('nav',logo,'wb-logo','',10,aria('Revive'))+
   '<nav aria-label="'+t('工作台','Workspace')+'">'+row(10,'grid')+
   '<div class="wb-group">'+t('AI 安全','AI SAFETY')+'</div>'+row(8,'chat')+row(9,'send')+
   '<div class="wb-group">'+t('网站防护','WEBSITE')+'</div>'+row(11,'risk')+row(12,'activity')+row(13,'dna')+row(14,'clock')+'</nav>'+
   '<div class="wb-side-end">'+row(15,'ticket')+b('more','<span>'+t('更多工具','More tools')+'</span>','wb-nav'+(tab<8?' on':''),'more','',aria(t('更多工具','More tools')))+
   '<a class="wb-nav" href="'+base+(english?'/':'/?lang=zh')+'" '+aria(t('返回 Citadel 官网','Back to Citadel'))+'>'+ico('external',19)+'<span>'+t('返回 Citadel 官网','Back to Citadel')+'</span></a></div></div>';
 }
 function bar(){
  return '<header class="wb-bar"><div class="wb-left">'+b('collapse',ico('panel',19),'wb-plain wb-toggle','','',aria(t('展开或收起侧栏','Toggle sidebar')))+b('menu',ico('menu',20),'wb-plain wb-mobile','','',aria(t('打开导航','Open menu')))+
    '<i class="wb-sep"></i>'+b('scope','<strong>'+t('Revive 商城','Revive Store')+'</strong>'+ico('expand',14),'wb-site','site')+
    '<span class="wb-demo">'+t('模拟数据','Demo data')+'</span></div><div class="wb-right">'+
    (tab===8||tab===9?ezBtn('recent',t('检查记录','History'),'wb-sub','clock'):tab<8?goLink(10,t('回到总览','Overview'),'wb-sub','left'):'')+
    b('help','<span>'+t('使用帮助','Help')+'</span>','wb-plain wb-help','help','',aria(t('使用帮助','Help')))+
    btn('lang',t('EN','中文'),'wb-plain wb-lang')+
    b('inbox',pending().length?'<i></i>':'','wb-plain wb-bell','bell','',aria(t('待确认事项','Your approvals')))+
    '<i class="wb-sep"></i>'+btn('account',t('登录','Sign in'),'wb-sign login-open','person','','aria-haspopup="dialog"')+'</div></header>';
 }
 function spark(){
    const nums=Traffic.summary.spark,high=Math.max(...nums);
    return '<svg viewBox="0 0 94 45" class="wb-spark" aria-hidden="true">'+nums.map((num,i)=>{
      const y=2+num/high*39;
      return '<rect x="'+i*3.94+'" y="'+(44-y)+'" width="2.85" height="'+y+'" rx="1.42" fill="'+(num>=10?'#367ceb':'#83b2fa')+'"/>';
    }).join('')+'</svg>';
 }
 function stats(){
  const list=openItems(),done=state().items.filter(x=>x.status==='fixed').length,n=easy.recent().length;
  const stat=(id,label,num,ic,tone,dec)=>b(id?'nav':'recent','<div><div class="wb-kpi-label">'+ico(ic,17)+label+'</div><strong>'+nfmt(num)+'</strong></div>'+dec,'wb-card wb-stat '+tone,'',id||'');
  const ring='<svg class="wb-donut" viewBox="0 0 54 54" aria-hidden="true"><circle cx="27" cy="27" r="21" fill="none" stroke="'+(list.length?'#ffe6ba':'#dcebea')+'" stroke-width="7"/><circle cx="27" cy="27" r="21" fill="none" pathLength="100" stroke="#f6a22c" stroke-width="7" transform="rotate(-90 27 27)" stroke-dasharray="'+(list.length?100*pending().length/list.length:0)+' 100"/></svg>';
  return '<div class="wb-stats">'+stat(11,t('待处理风险','Open issues'),list.length,'risk','orange',ring)+
   stat(11,t('已修复问题','Fixed issues'),done,'shield','green','<span class="wb-faint">'+ico('tick',42)+'</span>').replace('data-v="11"','data-v="fixed"')+
   stat(12,t('24 小时拦截','Blocked · 24h'),Traffic.summary.blocked,'activity','blue',spark())+
   stat(null,t('本次 AI 检查','AI checks'),n,'scan','purple','<span class="wb-faint">'+ico('file',38)+'</span>')+'</div>';
 }
 function nextTask(){
   const row=unresolved(),ready=row?.status==='ready',done=!row,manual=row?.index===null;
   const steps=[t('发现问题','Found'),t('副本修复','Local fix'),t('三重验证','Verified'),t('店主批准','Approval')];
   const pos=done?4:ready?3:row.status==='failed'?2:1;
   const desc=done?t('没有待处理的问题，可以查看操作记录。','Nothing is waiting. Review your history any time.'):ready?t('修复已通过三重验证。'+row.after,'All three checks passed. '+translate(row.after)):translate(row.impact);
   return '<section class="wb-card wb-task"><div class="wb-between"><h2>'+ico('star',21)+t('下一步','Up next')+'</h2>'+
    (done?tag(t('处理完成','All clear'),'jade'):itemTag(row))+'</div><h3>'+(done?t('当前事项已处理完毕','All caught up'):translate(row.title))+'</h3><p>'+desc+'</p>'+
    (manual?'':done?'<div class="wb-success">'+ico('tick')+t('巡检仍可随时运行','You can run another check any time')+'</div>':progress(steps,pos))+
    '<div class="wb-cta">'+(done?goLink(14,t('查看操作记录','Open activity'),'wb-btn main'):b('show',(ready?t('查看修复方案','Review fix'):t('查看问题','Review issue'))+ico('arrow',17),'wb-btn main','',row.id))+
    (done?'':b('proof',t('查看依据','Evidence'),'wb-link','',row.id))+'</div></section>';
 }
 function progress(labels,n){
  return '<div class="wb-progress">'+labels.map((txt,i)=>'<span class="'+(i<n?'passed':i===n?'now':'')+'"><i>'+(i<n?ico('check',13):i+1)+'</i>'+txt+'</span>').join('')+'</div>';
 }
 function dnaCard(){
  const count=activeRules().length;
  return '<section class="wb-gene"><canvas id="wb-gene" aria-hidden="true"></canvas><div class="wb-dna-label">'+ico('dna',21)+'SiteDNA</div>'+
    '<h3>'+t('已记住 '+count+' 条业务规则',count+' saved business '+(count===1?'rule':'rules'))+'</h3>'+
    '<p>'+t('每次商城改版，都会重新验证这些规则。','Retest store rules with every new release.')+'</p>'+
    goLink(13,t('查看业务记忆','View rules')+ico('arrow',16),'wb-gene-btn')+'</section>';
 }
 function home(){
   const report=b('report',t('导出报告','Report'),'wb-btn','down');
   const scan=b('patrol',t('立即巡检','Run check'),'wb-btn main','scan');
   return head(t('安全总览','Security overview')+'<span class="wb-normal"><i></i>'+t('本机模拟','Local demo')+'</span>',report+scan)+
     '<div class="wb-quick">'+goLink(8,names()[8],'wb-btn','chat')+goLink(9,names()[9],'wb-btn','send')+'</div>'+
     stats()+'<div class="wb-primary">'+nextTask()+dnaCard()+'</div>'+board(true);
 }
 function byFilter(key){
   return key==='open'?openItems():key==='all'?state().items:state().items.filter(x=>x.status===key)
 }
 function columns(){
   return [t('问题','Issue'),t('涉及功能','Area'),t('验证进度','Checks'),t('状态','Status'),t('操作','Action')];
 }
 function rows(small=false){
  const list=byFilter(small?'all':filter).filter(x=>small||[x.code,translate(x.title),translate(x.area)].join(' ').toLowerCase().includes(needle.trim().toLowerCase()));
  return list.map(x=>{
    const num=x.checks.filter(z=>z.ok).length;
    const checks=x.checks.length?'<span class="wb-cases">'+x.checks.map(z=>'<i class="'+(z.ok?'ok':'bad')+'"></i>').join('')+num+'/3</span>':'<span class="wb-dash">—</span>';
    const action=['ready','open','rollback','failed'].includes(x.status)?t('查看处理','Review'):t('查看详情','Details');
    return '<tr data-issue="'+x.id+'"><td><div class="wb-issue"><i class="wb-sq '+x.id+'">'+ico(storyIcon(x.id))+'</i><b>'+translate(x.title)+'</b></div></td><td>'+translate(x.area)+'</td><td>'+checks+'</td><td>'+itemTag(x)+'</td><td>'+b('show',action+ico('right',14),'wb-link','',x.id,aria(action+' · '+translate(x.title)))+'</td></tr>';
  }).join('')||'<tr><td colspan="5" class="wb-empty">'+t('没有符合条件的问题','No matching issues')+'</td></tr>';
 }
 function board(small=false){
   const filters={open:t('待处理','Open'),fixed:t('已修复','Fixed'),accepted:t('已接受风险','Accepted'),dismissed:t('误报','False alarm'),all:t('全部','All')};
   const tabs=Object.entries(filters).map(([k,v])=>b('filter',v+' <small>'+byFilter(k).length+'</small>','wb-filter'+(k===filter?' on':''),'',k,'aria-pressed="'+(k===filter)+'"')).join('');
   return '<section class="wb-card wb-board">'+(small?'<div class="wb-between"><h2>'+t('风险与修复','Issues & fixes')+'</h2>'+b('all',t('查看全部','View all')+ico('right',15),'wb-link')+'</div>':
    '<div class="wb-filters"><div>'+tabs+'</div><label>'+ico('find')+'<input id="wb-find" type="search" value="'+esc(needle)+'" placeholder="'+t('搜索问题或功能','Find an issue')+'" aria-label="'+t('搜索','Search')+'"></label></div>')+
    '<table class="wb-table"><thead><tr>'+columns().map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody id="wb-rows">'+rows(small)+'</tbody></table></section>';
 }

 function memoryPage(){
  const list=activeRules();
  return head(t('业务记忆','Business rules'),b('report',t('导出报告','Report'),'wb-btn','down'),t('SiteDNA 只记录成功发布的规则。改版后，旧规则要用新样本再测一次。','SiteDNA only remembers rules after a healthy release. Test again after every update.'))+
   '<div class="wb-memory">'+dnaCard()+list.map(m=>{
    const row=get(m.id);
    const all=state().memory.filter(x=>x.id===m.id);
    return '<section class="wb-card wb-rule"><div class="wb-between"><h2>'+ico(storyIcon(m.id))+translate(row.area)+'</h2>'+tag('v'+m.version,'jade')+'</div><h3>'+translate(m.rule)+'</h3>'+
     '<div class="wb-rule-count">'+ico('check',15)+t('上次验证通过','Verified')+' · '+m.code+' · 3/3</div>'+
     '<div class="wb-cta">'+(row.status==='fixed'?b('retest',t('在下一版复测','Test next version'),'wb-btn','reset',m.id):b('show',t('查看新版本','Review update'),'wb-btn','',m.id))+
     b('chain',t('版本记录','Versions')+' ('+all.length+')','wb-link','',m.id)+'</div></section>';
   }).join('')+'<div class="wb-card wb-rule wb-note"><h2>'+ico('lock')+t('什么不会被记住？','What stays out?')+'</h2><p>'+t('顾客留言、联系方式、验证失败的方案，都不能变成长期规则。撤回发布时，新规则也会一起撤回。','Customer messages, personal details and failed fixes cannot become rules. Undoing a release also undoes its new rule.')+'</p>'+goLink(8,t('试试虚假授权检查','Check for false permission')+ico('right',16),'wb-link')+'</div></div>';
 }
 function journal(){
  const rows=state().history;
  return head(names()[14],b('report',t('导出报告','Report'),'wb-btn','down'),t('按操作顺序倒序排列，包括演示站点的初始记录。','Newest first, including the original sample records.'))+
   '<section class="wb-card wb-journal"><div class="wb-between"><h2>'+t('商城变更','Store changes')+' · '+rows.length+'</h2>'+b('recent',t('AI 检查记录','AI checks'),'wb-link','clock')+'</div>'+
   rows.map(r=>'<div class="wb-row"><code>#'+String(r.seq).padStart(2,'0')+'</code><i class="wb-sq '+r.id+'">'+ico(storyIcon(r.id))+'</i><div><strong>'+translate(r.label)+'</strong><p>'+translate(r.detail)+'</p></div>'+(r.id!=='site'?b('show',r.code+' '+ico('right',14),'wb-link','',r.id,aria(t('查看当前状态','View current status'))):'')+'</div>').join('')+'</section>';
 }
 function panel(){
   switch(tab){
    case 10:return home();
    case 11:return head(names()[11],b('report',t('导出报告','Report'),'wb-btn','down'),t('先看对顾客有什么影响，再决定要不要改。','Review customer impact before you decide.'))+board();
    case 12:return head(names()[12],b('replay',t('模拟访问回放','Replay visits'),'wb-btn','activity'),t('基于示例流量，不代表真实网站的访问或拦截结果。','Sample traffic only, not live measurements or protection.'))+Traffic.render();
    case 13:return memoryPage();
    case 14:return journal();
    case 15:return samplesView.page(names()[15]);
   }
 }
 function storageMessage(){
  if(storageProblem==='conflict')return t('其他页面已更改记录，本页没有覆盖它。请先导出本页报告，再刷新查看最新记录。','Saved activity changed elsewhere. Nothing was overwritten. Export this page’s report, then reload for the latest activity.');
  if(storageProblem==='read')return t('浏览器无法读取本机记录。本页操作只保留到刷新前，请先导出报告。','Saved activity is unavailable. This session is temporary. Export a report before reloading.');
  if(storageProblem==='write')return t('浏览器无法保存本次操作，刷新后可能丢失进度。请先导出报告。','This browser cannot save your progress. Export a report before reloading.');
  if(model.invalid)return t('无法恢复本机记录，已保留原数据。当前仅展示初始样本，确认重置后才能继续操作。','Saved activity could not be restored. Your data is untouched. Only the initial sample is shown. Reset the demo to continue.');
  if(model.full)return t('本机已记录 '+nfmt(Desk.limit)+' 次操作，已暂停写入。请先导出报告，再重置演示。','The '+nfmt(Desk.limit)+'-action limit has been reached. Export a report, then reset the demo to continue.');
  return '';
 }
 function storageNotice(){
  const msg=storageMessage();
  return msg?'<div class="wb-storage" role="alert">'+msg+'</div>':'';
 }
 // Give each visit to the risk list its own filters. Keep search text in memory.
 const visits=new Map();
 function rememberList(){
   let visit=history.state?.wbList;
   if(!visits.has(visit)){
     visit=performance.timeOrigin+'-'+(visits.size+1);
     try{history.replaceState({wbList:visit},'')}catch{return}
   }
   visits.set(visit,{filter,needle});
 }
 function paint(page){
  const legacy=tab<8;
  app.className='wb-frame'+(slim||legacy?' narrow':'')+(legacy?' legacy':'');
  app.innerHTML='<aside class="wb-side">'+sidebar()+'</aside><div class="wb-work">'+bar()+
    (page??'<main class="wb-view">'+storageNotice()+panel()+'<div class="wb-foot"><span>'+ico('lock',14)+t('演示环境 · 本机模拟，不会改动真实网站','Demo only · Nothing changes on a live website')+'</span>'+b('reset',t('重置演示','Reset demo'),'wb-link','reset')+'</div></main>')+'</div>';
  if(tab===11)rememberList();
  if(tab===12)Traffic.init($q('.wb-view'));
  if($('wb-gene'))drawGene();
 }
 function drawGene(){
  const canvas=$('wb-gene');if(!canvas)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const d=Math.min(window.devicePixelRatio||1,2);canvas.width=w*d;canvas.height=h*d;
  const pen=canvas.getContext('2d');pen.scale(d,d);
  let rnd=123;const rand=()=>((rnd=Math.imul(1664525,rnd)+1013904223>>>0)/4294967296);
  const dot=(x,y,r,c,opacity=1)=>{pen.fillStyle=c;pen.globalAlpha=opacity;pen.beginPath();pen.arc(x,y,r,0,Math.PI*2);pen.fill()};
  const line=(p,q,c,opacity,z=1)=>{pen.globalAlpha=opacity;pen.strokeStyle=c;pen.lineWidth=z;pen.beginPath();pen.moveTo(...p);pen.lineTo(...q);pen.stroke()};
  const scale=Math.min(h/245,w/362,1.4);
  const pos=(a,k,f=0,shift=0)=>{
   const u=a/38+.23+k*Math.PI+shift,r=(47+f)*Math.cos(u);
   return [w*.81+(.55*a+r*.835)*scale,h*.45+(-.835*a+r*.55)*scale,Math.sin(u)]
  };
  pen.globalCompositeOperation='lighter';
  for(let i=0;i<570;i++)dot(rand()*w,rand()*h,rand()*.98,'#9bf8f9',rand()*.48);
  for(let i=-210;i<=210;i+=6){
    let p=pos(i,0),q=pos(i,1);
    line(p,q,'#66e5f6',.29,.9);
    for(let j=1;j<14;j++){
     const s=j/14;dot(p[0]+s*(q[0]-p[0]),p[1]+s*(q[1]-p[1]),.72,j<7?'#68ffde':'#60a2ff',.58);
    }
  }
  for(let k=0;k<2;k++){
   const c=k?'#458bff':'#26f7cb';
   for(let j=0;j<14;j++){
    let old;for(let i=-226;i<226;i+=2){
      const pt=pos(i,k,4*Math.cos(i/37+j*3),Math.sin(i/48+j)*.124);
      if(old)line(old,pt,c,.113+.07*pt[2],j<3?1.45:.6);old=pt;
    }
   }
   for(let j=0;j<1500;j++){
    const [x,y,z]=pos(rand()*450-225,k,(rand()+rand()-1)*(j%5===0?52:16),(rand()-.5)*.25);
    dot(x,y,rand()**3*1.45+.27,j%8?c:'#ffffff',(.68+.31*z)*rand());
   }
   for(let a=-210;a<=210;a+=18){
    const [x,y,z]=pos(a,k),r=a%72===0?20:11;
    const g=pen.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,c);g.addColorStop(.24,c+'60');g.addColorStop(1,c+'00');dot(x,y,r,g,.76+z*.22);
    dot(x,y,r*.11,'white',.8+z*.18);
   }
  }
 }
 let raf;window.addEventListener('resize',()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(drawGene)});
 function persist(clear=false){
   // undefined means that even the initial read failed. null means no saved data.
   if(lastStored===undefined)return false;
   try{
     if(localStorage.getItem(key)!==lastStored){
       storageProblem='conflict';
       return false;
     }
     const value=clear?null:JSON.stringify(model.save());
     if(clear)localStorage.removeItem(key);
     else localStorage.setItem(key,value);
     lastStored=value;
     storageProblem='';
     return true;
   }catch{storageProblem='write';return false}
 }
 function commit(action,id,arg){
   if(!model.act(action,id,arg)){toast(t('状态已变化，请重新查看。','State changed. Please check again.'));return false}
   if(tab===11){
    const now=get(id).status;
    filter=['fixed','accepted','dismissed'].includes(now)?now:'open';
   }
   persist();render();return true;
 }
 function openPanel(title,body,footer='',cls=''){
   show(title,'<div class="wb-content">'+body+'</div>',footer?'<div class="wb-bottom">'+footer+'</div>':'');
   modal.className='wb-pop '+cls;
   const close=$q('[data-act=close]',modal);
   if(close)close.focus({preventScroll:true});
 }
 const closeBtn=txt=>btn('close',txt||t('返回','Back'),'wb-btn');
 const labelBox=(heading,txt,cl='')=>'<div class="wb-box '+cl+'"><b>'+heading+'</b><p>'+txt+'</p></div>';
 function confirmAct(x,action){
   const msgs={
    approve:[t('批准模拟发布？','Approve this demo release?'),t('批准后会检查店铺能否正常使用。如果检查失败，工作台会自动撤回这次改动。','The store is checked after the release. If that check fails the change is rolled back automatically.'),t('确认发布','Approve release')],
    undo:[t('撤回这次发布？','Undo this release?'),t('恢复到本次发布前的状态，一起撤回本次新增的业务记忆。操作记录仍然保留。','The previous state will be restored, including the rule history. The activity log stays intact.'),t('确认撤回','Undo release')],
    accept:[t('接受这项风险？','Accept this risk?'),t('不修复这个问题。之后可以在「已接受风险」里重新打开。','No fix will be applied. You can reopen it under Accepted.'),t('接受风险','Accept risk')],
    dismiss:[t('将它标记为误报？','Mark as a false alarm?'),t('请先确认依据不足以证明问题存在。你仍然可以从误报列表里重新打开。','Make sure the evidence does not support the issue. You can reopen it later.'),t('标记误报','Mark false alarm')]
   };
   const [title,text,ok]=msgs[action];
   openPanel(title,'<h3>'+translate(x.title)+'</h3>'+labelBox(x.code+' · v'+x.version,text)+
    (action==='approve'?'<label class="wb-option"><input id="wb-fault" type="checkbox"><span>'+t('演示发布后异常，看看如何自动撤回','Simulate a failed health check and automatic rollback')+'</span></label>':'')+
    '<p class="wb-tip">'+t('只影响本机的演示数据。','Only this local simulation is affected.')+'</p>',b('show',t('再看看','Go back'),'wb-btn','',x.id)+b('commit',ok,'wb-btn main','',action+':'+x.id));
 }
 function detail(id,proof=false){
   const x=get(id);if(!x)return;
   const ready=x.status==='ready',fixed=x.status==='fixed',closed=['accepted','dismissed'].includes(x.status);
   const revise=['open','failed','rollback'].includes(x.status);
   const automatic=x.index!==null;
   const fail=x.status==='failed',rollback=x.status==='rollback';
   const evidence='<details class="wb-evidence" '+(proof?'open':'')+'><summary>'+ico('file')+t('判断依据','Evidence')+' · '+x.evidence.length+ico('expand',17)+'</summary><ol>'+x.evidence.map(e=>'<li>'+translate(e)+'</li>').join('')+'</ol></details>';
   const notice=rollback?labelBox(t('已恢复发布前的状态','Previous state restored'),t('当前没有发布这个版本，也没有为它新增规则。可在副本上重新验证。','This version is not live. No new rule was saved. You can check it again.'),'warm'):fail?labelBox(t('验证没通过，已停止发布','Release stopped'),t('现有版本不受影响。请换一种方案重试。','The current version is unchanged. Pick another fix and retry.'),'warm'):fixed?labelBox(t('发布后检查正常','The store passed its health check'),t('已写入业务记忆。你可以复测新版本，或撤回这次改动。','Saved to business rules. Test the next version or undo this change.'),'good'):'';
   const policy=automatic&&!closed?'<h4>'+t('修复前后','What changes')+'</h4><div class="wb-changes"><div><i>−</i>'+translate(x.before)+'</div><div><i>+</i>'+translate(x.after)+'</div></div>':'';
   const choices=revise&&automatic?'<label class="wb-choice">'+t('选择要验证的方案','Choose a fix')+'<select id="wb-policy">'+Desk.policies(id).map((p,i)=>'<option value="'+p.id+'"'+(p.id===x.policy?' selected':'')+'>'+translate(p.label)+(i?'':t('（推荐）',' (recommended)'))+'</option>').join('')+'</select></label>':'';
   const tests=x.checks.length&&!closed?'<h4>'+t('三重验证','Three checks')+' <small>'+x.checks.filter(c=>c.ok).length+' / 3</small></h4><div class="wb-tests">'+x.checks.map((c,i)=>'<details><summary><i class="'+(c.ok?'ok':'bad')+'">'+ico(c.ok?'tick':'warn')+'</i>'+[t('方案格式正确','Rule format'),t('正常功能不受影响','Ordinary tasks work'),t('原问题不再出现','Original issue is gone')][i]+'<span>'+ (c.ok?t('通过','Passed'):t('未通过','Failed'))+'</span>'+ico('expand',15)+'</summary><p>'+translate(c.detail)+'</p></details>').join('')+'</div>':'';
   const bottomLink=revise&&x.status!=='rollback'?'<div class="wb-decide">'+b('accept',t('接受风险','Accept risk'),'wb-link','',id)+b('dismiss',t('标为误报','False alarm'),'wb-link','',id)+'</div>':'';
   let cta=closeBtn(t('暂不处理','Not now'));
   if(ready)cta+=b('approve',t('批准模拟发布','Approve demo release'),'wb-btn main','check',id);
   if(revise&&automatic)cta+=b('repair',t('在副本中验证','Test on copy'),'wb-btn main','scan',id);
   if(fixed)cta=b('undo',t('撤回发布','Undo release'),'wb-btn','reset',id)+b('retest',t('复测下一版','Test next release'),'wb-btn main','scan',id);
   if(closed)cta=closeBtn()+b('reopen',t('重新处理','Reopen'),'wb-btn main','reset',id);
   openPanel(t('风险与修复','Issue review'),'<div class="wb-between"><code>'+x.code+' · v'+x.version+' / '+translate(x.area)+'</code>'+itemTag(x)+'</div>'+
    '<h3>'+translate(x.title)+'</h3><p>'+translate(x.impact)+'</p>'+storageNotice()+notice+evidence+policy+choices+tests+bottomLink+
    '<div class="wb-tip">'+ico('lock',15)+t('这是本机演示，不会修改商城。','Local simulation. No live store changes.')+'</div>',cta,'drawer');
 }

 function report(){
  openPanel(t('导出工作台报告','Export a report'),'<h3>'+t('Revive 商城 · 演示数据','Revive Store · Sample data')+'</h3>'+
   '<p>'+t('包括问题、判断依据、修复前后、验证结果和撤回记录。不含你输入的文本或任何登录信息。','Includes issues, evidence, changes, checks and rollbacks. Your drafts and login information are excluded.')+'</p>'+
   labelBox(t('报告范围','Report contents'),t(state().items.length+' 个问题 · '+state().history.length+' 条变更记录 · '+activeRules().length+' 条业务规则',state().items.length+' issues · '+state().history.length+' events · '+activeRules().length+' rules')),
   b('json',t('导出数据 (JSON)','Data (JSON)'),'wb-btn','down')+b('text',t('下载文字报告','Save text report'),'wb-btn main','file'));
 }
 function saveReport(type){
  const now=new Date(),dt=now.toISOString().slice(0,10);
  const data=state();
  if(type==='json')downloadJson({simulation:true,site:'Revive',generated:now.toISOString(),...data},'Revive-'+dt+'.json');
  else{
   const text=['Revive · '+t('演示站点报告（非真实检测）','Simulated store report · not a live assessment'),now.toLocaleString(english?'en-GB':'zh-CN'),'',
    ...data.items.flatMap(x=>[x.code+'  '+translate(x.title)+' · '+status()[x.status],
     t('发现：','Issue: ')+translate(x.summary),
     t('依据：','Evidence: ')+x.evidence.map(translate).join(' '),
     t('改动建议：','Proposal: ')+translate(x.before)+' → '+translate(x.after),
     t('验证：','Checks: ')+(x.checks.length?x.checks.map(y=>translate(y.label)+' / '+translate(y.detail)).join(' | '):t('未运行','Not run')),'']),
    t('业务记忆','Business rules'),...activeRules().map(x=>x.code+' v'+x.version+' '+translate(x.rule)),'',
    t('操作记录（最新在前）','Activity (most recent first)'),...data.history.map(x=>'#'+x.seq+' '+x.code+' '+translate(x.label)+' · '+translate(x.detail))].join('\r\n');
   const a=document.createElement('a'),url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}));
   a.href=url;a.download='Revive-'+dt+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  modal.close();
 }
 function help(){
  if(tab<8){$q('[data-act=help]:not(.wb-plain)')?.click();return}
  if(tab===8||tab===9){easy.act('help');return}
  openPanel(t('第一次用 Revive？','New to Revive?'),'<p>'+t('这是模拟商城，所有操作都在本机完成，不会访问或修改你的真实网站。','This is a fictional store. Operations only affect the local simulation.')+'</p>'+
   labelBox(t('处理风险','Review issues'),t('在总览点「查看修复方案」，看改动前后，再批准模拟发布。勾选异常演示可以看到自动撤回。','Review a proposed change and approve the simulated release. Try a failed health check to see it roll back.'))+
   labelBox(t('把内容交给 AI 前','Before using AI'),t('点「内容检查」检查留言或文件；点「发送前检查」核对一份模拟报告能否发给收件人。','Check a note or text file, or review a report and its recipient before sending.'))+
   labelBox(t('记录保存在什么地方？','Where is my data?'),storageMessage()||t('修复和审批记录保存在当前浏览器。AI 检查只保留本页最近 20 次结论，刷新即清空。','Release decisions stay in this browser. The latest 20 AI check results disappear on refresh.')),
   b('reset',t('重置演示','Reset demo'),'wb-link','reset')+closeBtn(t('知道了','Got it')));
 }
 function scope(){
  openPanel(t('当前站点','Current site'),'<h3>'+t('Revive 商城','Revive Store')+'</h3>'+tag(t('演示数据','Demo data'),'blue')+
    labelBox(t('工作台','Workspace'),t('用虚构的订单、价格和收藏验证商城改动。这里没有连接生产服务器。','Practice with fictional orders, prices and favorites. No live server connection.'))+
    labelBox(t('商城后台','Store administration'),t('如需管理商品、订单或查看原商城的访问记录，请使用管理员账号登录。','Use admin sign-in for store products, orders and store activity.')),
    '<a href="'+base+(english?'/#lab':'/?lang=zh#lab')+'" class="wb-link">SiteDNA '+t('实验室','Lab')+ico('external',16)+'</a>'+btn('account',t('去登录','Sign in'),'wb-btn main','person'));
 }
 function checkRun(){
   if(!commit('patrol','site'))return;
   const msg=translate(state().history[0].detail);
   openPanel(t('本次巡检完成','Checks complete'),storageNotice()+'<h3>'+t('已复查发布过的业务规则','Published rules rechecked')+'</h3><p>'+msg+'</p>'+
     activeRules().map(x=>'<div class="wb-checked">'+ico('tick')+translate(x.rule)+' <b>3/3</b></div>').join('')+
     '<p class="wb-tip">'+t('使用本机模拟样本，不扫描真实网站。','Runs on fictional records on this device.')+'</p>',goLink(14,t('操作记录','Activity'),'wb-link')+closeBtn(t('完成','Done')));
 }
 function act(a,v,el){
   const id=v.split(':')[1]||v;
   switch(a){
    case 'nav':{
     const to=v==='fixed'?11:Number(v);
     if(to===11){needle='';filter=v==='fixed'?'fixed':'open'}
     if(to===8||to===9){if(modal.open)modal.close();easy.act('tab',String(to))}
     else go(to);break;
    }
    case 'collapse':slim=!slim;if(tab<8){app.classList.toggle('narrow')}else app.classList.toggle('narrow',slim);drawGene();break;
    case 'menu':openPanel(t('工作台','Workspace'),sidebar(),'','mobile');break;
    case 'scope':scope();break;
    case 'replay':go(6);lab.act('pane','traffic');easy.focus();break;
    case 'all':needle='';filter='all';go(11);break;
    case 'filter':filter=v;render();$q('.wb-filter.on')?.focus({preventScroll:true});break;
    case 'show':case 'proof':detail(id,a==='proof');break;
    case 'reopen':case 'repair':case 'retest':{
     const opt=a==='repair'?$('wb-policy')?.value:undefined;
     if(commit(a,id,opt))detail(id);break;
    }
    case 'approve':case 'accept':case 'undo':case 'dismiss':confirmAct(get(id),a);break;
    case 'commit':{
     const task=v.split(':')[0],arg=task==='approve'?($('wb-fault').checked?'fault':'healthy'):undefined;
     if(commit(task,id,arg))detail(id);
     break;
    }
    case 'inbox':openPanel(t('待你确认','Approvals'),pending().length?pending().map(x=>b('show',translate(x.title)+ico('right',18),'wb-inbox',storyIcon(x.id),x.id)).join(''):'<p>'+t('暂时没有需要批准的修复。','No fixes awaiting approval.')+'</p>',goLink(11,t('查看风险','Review issues'),'wb-link')+closeBtn());break;
    case 'chain':openPanel(t('版本记录','Version history'),state().memory.filter(x=>x.id===id).map((x,i)=>labelBox(x.code+' · v'+x.version+(i?'':t(' · 当前生效',' · Active')),translate(x.rule))).join('')+'<p>'+t('撤回的版本只出现在操作记录里。','Rolled back versions appear only in Activity.')+'</p>',goLink(14,t('查看操作记录','Open activity'),'wb-link')+closeBtn());break;
    case 'more':easy.act('tools');break;
    case 'recent':easy.act('recent');break;
    case 'help':help();break;
    case 'report':report();break;
    case 'sample-reset':samplesView.clear();break;
    case 'sample-export':samplesView.exportRows(v);break;
    case 'text':case 'json':saveReport(a);break;
    case 'patrol':checkRun();break;
    case 'reset':openPanel(t('重置工作台演示？','Reset this demo?'),'<p>'+t('恢复演示站点的初始状态，清除本机练习记录和输入草稿。真实商城不受影响。','Restore the initial demo, removing local decisions and drafts. The store is unaffected.')+'</p>',closeBtn(t('取消','Cancel'))+b('do-reset',t('确认重置','Reset demo'),'wb-btn main'));break;
    case 'do-reset':
     if(!persist(true)){
       const msg=storageProblem==='write'?t('浏览器不允许清除本机记录。请检查存储权限后重试。','Allow browser storage and try again. Your local activity has not been cleared.'):storageMessage();
       openPanel(t('重置未完成','Reset failed'),'<p role="alert">'+msg+'</p>',closeBtn());
       break;
     }
     history.replaceState(null,'',location.pathname+location.search);location.reload();break;
   }
 }
 app.addEventListener('input',e=>{if(e.target.id==='wb-find'){needle=e.target.value;rememberList();$('wb-rows').innerHTML=rows()}});
 app.addEventListener('input',e=>{if(e.target.id==='wb-sample-query')samplesView.refresh()});
 app.addEventListener('change',e=>{if(e.target.id==='wb-sample-status')samplesView.refresh()});
 app.addEventListener('click',e=>{
  const row=e.target.closest('tr[data-issue]');
  const opener=e.target.closest('button')||row?.querySelector('button');
  returnFocus=opener?{tab,opener,issue:row?.dataset.issue,...opener.dataset}:null;
  if(row&&!e.target.closest('button'))detail(row.dataset.issue);
 });
 modal.addEventListener('close',()=>{
   if(modal.open)return;
   const target=returnFocus;
   returnFocus=null;
   if(!target||target.tab!==tab||target.opener.isConnected)return;
   // A successful action repaints the page and detaches the original button.
   const buttons=$all('main button:not(:disabled)',app);
   const next=(target.issue&&buttons.find(x=>x.closest('tr')?.dataset.issue===target.issue))||
     buttons.find(x=>x.dataset.act===target.act&&x.dataset.v===target.v)||
     buttons.find(x=>x.dataset.act==='wb-show'&&x.dataset.v===target.v)||$q('main h1',app);
   next?.focus({preventScroll:true});
 });
 modal.addEventListener('change',e=>{if(e.target.id==='wb-policy'){
   const id=$q('[data-act=wb-repair]',modal)?.dataset.v;
   const choice=Desk.policies(id).find(x=>x.id===e.target.value);
   if(choice){
    $q('.wb-changes div:last-child',modal).innerHTML='<i>+</i>'+translate(choice.detail);
    const tests=$q('.wb-tests',modal);
    if(tests)tests.hidden=tests.previousElementSibling.hidden=choice.id!==get(id).policy;
   }
 }});
 modal.addEventListener('click',e=>{
   if(e.target===modal&&modal.classList.contains('wb-pop')){
     const r=modal.getBoundingClientRect();
     if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
   }
 });
 function initial(fallback){
   let k=location.hash.slice(1);
   if(k==='content')return 6;if(k==='en')return 8;
   const x=hashes.indexOf(k);
   return x!==-1&&x!==7?x:fallback;
 }
 function sync(){
   const expected=hashes[tab];
   if(expected==null||tab===7)return;
   if(location.hash.slice(1)!==expected){try{history.pushState(null,'',location.pathname+location.search+(expected?'#'+expected:''))}catch{}}
 }
 window.addEventListener('hashchange',()=>{
   if(location.hash==='#customers')return;
   if(modal.open)modal.close();
   tab=initial(10);
   if(tab===11){
     const visit=visits.get(history.state?.wbList);
     filter=visit?.filter??'open';
     needle=visit?.needle??'';
   }
   render();
   if(tab===6)lab.act('pane',location.hash==='#content'?'content':'traffic');
   window.scrollTo(0,0);easy.focus();
 });
 return {paint,act,initial,sync}
}

