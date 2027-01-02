'use strict';
const $=s=>document.querySelector(s), app=$('#app'), dialog=$('#drawer');
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const date=ms=>new Date(ms).toLocaleString('zh-CN',{hour12:false});
const money=c=>'¥'+(c/100).toFixed(2);
let session,state,shop,page,filter='',query='',hours=24,serial=0,busy=false,timeout;
const owner=()=>session.user?.role==='owner';
const apiRoot='/api/revive/';
const deadline=ms=>globalThis.AbortSignal?.timeout?.(ms);
async function api(path,data,signal) {
  // A 307/308 must not cause a second delivery of a purchase.
  const response=await fetch(apiRoot+path,data?{signal,method:'POST',redirect:path==='order'?'error':'follow',
    headers:{'Content-Type':'application/json','X-Revive-User':String(session?.user?.id||0)},body:JSON.stringify(data)}:{signal});
  const result=await response.json();
  if(!response.ok) throw Object.assign(new Error(result.error),{status:response.status});
  if(path==='session'){
    result.defense=response.headers.get('X-Revive-Defense')==='1';
    result.viewTag=response.headers.get('X-Revive-View');
  }
  return result;
}
function toast(text){
  const el=$('#toast');el.textContent=text;el.hidden=false;
  clearTimeout(timeout);timeout=setTimeout(()=>el.hidden=true,4000);
}
const iconPaths={
  back:'M20 12H4m6-6-6 6 6 6',
  external:'M14 4h6v6m0-6L10 14M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
  next:'M9 5l7 7-7 7',refresh:'M20 6v5h-5M4 18v-5h5M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
  logo:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8.5 11.5l2.4 2.4 4.7-5',
  home:'M5 3h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM16 3h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2V5q0-2 2-2ZM5 14h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2v-3q0-2 2-2ZM16 14h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2v-3q0-2 2-2Z',
  risks:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM12 7v5m0 4h.01',
  traffic:'M2 12h4l3-9 5 18 4-12 2 3h2',
  memory:'M3 3c11 0 6 18 18 18M21 3C9 3 14 21 3 21M6 4h12M9 8h6M9 16h6M6 20h12',
  history:'M3 11a9 9 0 1 1 1 6M3 5v6h6M12 7v5l4 2',
  check:'M4 3h12l4 4v14H4zM8 13l3 3 5-6',
  send:'M21 3 3 10l7 3 3 8zM10 13 21 3',
  shop:'M4 10v11h16V10M2 9l2-6h16l2 6q-2 5-5 1-5 4-10 0-3 4-5-1zM9 21v-6h6v6',
  orders:'M4 5h16v16H4zM8 3h8v5H8zM8 12h8M8 16h5',
  customers:'M15 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2q0-5 8-5t8 5v2',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  menu:'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',close:'M6 6l12 12M18 6 6 18',
  scan:'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M2 12h20',
  arrow:'M4 12h16m-6-6 6 6-6 6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  done:'M4 12l5 5L20 6',exit:'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5'
};
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+iconPaths[name]+'"/></svg>';
function backToSite(){
  // The standalone offline store redirects / back to /revive.
  if(session?.online===false||(!session&&location.protocol!=='https:'))return '';
  return '<a class="site-link" href="/?lang=zh">'+icon('back')+'返回官网</a>';
}
function demoLink(){
  if(!session?.online)return '';
  return '<a class="site-link demo-link" href="/revive/demo/" target="_blank" rel="noopener noreferrer" title="在新标签页体验虚构店铺">'+
    '接入中心演示版'+icon('external')+'</a>';
}
const brand='<div class="brand"><span>'+icon('logo')+'</span>Revive</div>';
const button=(a,t,v='',cls='')=>'<button type="button" class="'+cls+'" data-a="'+a+'" data-v="'+esc(v)+'">'+t+'</button>';
const link=(p,t,cls='')=>'<a class="'+cls+'" href="#'+p+'"'+(cls==='selected'?' aria-current="page"':'')+'>'+t+'</a>';
const tag=(t,cls='')=>'<span class="tag '+cls+'">'+esc(t)+'</span>';
const labels={ready:'待批准',open:'可加强',failed:'验证失败',active:'已生效',pass:'通过',review:'请复核',block:'建议阻断',placed:'已下单',requested:'退货待处理',returned:'已退货',declined:'退货已拒绝'};
const badge=s=>tag(labels[s],s);
const names={home:'安全总览',risks:'风险与修复',traffic:'访问防护',memory:'业务记忆',history:'操作记录',check:'内容检查',send:'发送前检查',shop:'商品管理',orders:'订单与退货',customers:'顾客',settings:'系统设置'};
function nav(){
  const rows=keys=>keys.map(k=>link(k,icon(k)+(k==='shop'&&!owner()?'浏览商品':names[k]),k===page?'selected':'')).join('');
  return brand+'<nav aria-label="工作台导航">'+(owner()?rows(['home'])+'<small>网站防护</small>'+rows(['risks','traffic','memory','history'])+'<small>内容安全</small>'+rows(['check','send'])+'<small>Revive 商城</small>'+rows(['shop','orders','customers','settings']):rows(['shop','orders']))+'</nav>';
}
// Compact navigation shares the same routes and role restrictions as the sidebar.
function compactNav(){
  const tabs=owner()?{home:'总览',risks:'规则',traffic:'防护',orders:'订单'}:{shop:'商品',orders:'订单'};
  const items=Object.entries(tabs).map(([key,title])=>
    link(key,icon(key)+title,key===page?'selected':'')).join('');
  return '<div class="dock"><nav aria-label="快捷导航">'+items+'</nav>'+
    '<button type="button" class="menu" data-a="nav" aria-label="菜单" aria-haspopup="dialog" aria-controls="drawer">'+icon('menu')+'</button></div>';
}
const empty=txt=>'<p class="empty">'+txt+'</p>';
const heading=(title,sub='',actions='')=>'<header><div><h1>'+title+'</h1>'+(sub?'<p>'+sub+'</p>':'')+'</div><div class="actions">'+actions+'</div></header>';
function modal(title,html) {
  dialog.innerHTML='<header><h2 id="dialog-title">'+esc(title)+'</h2>'+button('close',icon('close')+'<span class="sr">关闭</span>','','plain')+'</header><div class="panel">'+html+'<p class="error" role="alert"></p></div>';
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
function login(register=false){
  const first=session.setup&&(!session.online||target()==='setup');
  const mode=first?'setup':register?'register':'login';
  const title=first?'设置店主账号':register?'注册顾客账号':'登录 Revive';
  return '<div class="welcome"><div class="intro"><div class="intro-top">'+brand+backToSite()+'</div>'+
    ribbons+shield('brand')+'<div class="welcome-copy"><h2>守好每一笔订单。</h2><p>管理商品与退货，在副本中验证新规则。</p></div></div>'+
    '<main><form id="'+mode+'" class="auth"><small>'+(session.online?'Revive 商城':'Revive 本机商城')+'</small><h1>'+title+'</h1>'+
    (first?'<p>'+(session.online?'请使用服务器生成的一次性初始化码。':'首次使用，请从 Revive 启动窗口复制一次性初始化码。')+'只有店主能管理商城和批准规则。</p><label>初始化码<input required name="key" autocomplete="off" type="password"></label>':'')+
    '<label>用户名<input name="name" required minlength="2" maxlength="32" autocomplete="username"></label>'+
    '<label>密码<input name="password" required minlength="12" maxlength="128" type="password" placeholder="至少 12 位" autocomplete="'+(mode==='login'?'current-password':'new-password')+'"></label>'+
    '<button class="main">'+title+icon('arrow')+'</button><p class="error" role="alert"></p>'+
    (first?(session.online?link('login','返回登录','text'):''):link(register?'login':'register',register?'已有账号，返回登录':'注册顾客账号','text'))+'</form>'+demoLink()+'</main></div>';
}
// Decorative artwork is entirely local. The status glyph follows the last
// inspection, never the number of optional rules a merchant has enabled.
function shield(mark){
  const symbol={
    pass:'M66 109L92 135L144 80',
    alert:'M104 74V113M104 143V144',
    pending:'M104 78V111L126 125',
    brand:'M69 143V79H108A24 24 0 0 1 108 127H92M111 127L133 149'
  }[mark];
  return `<svg class="shield" aria-hidden="true" viewBox="0 0 290 260">
    <defs>
      <linearGradient id="rv-edge" x1="0" x2=".25" y2="1">
        <stop stop-color="#4e8de1"/><stop offset=".12" stop-color="#d8efff"/>
        <stop offset=".21" stop-color="#f9ffff"/><stop offset=".24" stop-color="#b2d9ff"/>
        <stop offset=".37" stop-color="#619aff"/><stop offset=".62" stop-color="#3875e6"/>
        <stop offset=".73" stop-color="#9bc8ff"/><stop offset=".88" stop-color="#4089fc"/>
        <stop offset="1" stop-color="#1152c2"/>
      </linearGradient>
      <linearGradient id="rv-rim" x1=".15" x2=".85" y2="1">
        <stop stop-color="#fff"/><stop offset=".19" stop-color="#bee7ff"/>
        <stop offset=".35" stop-color="#ecffff"/><stop offset=".61" stop-color="#6caaff"/>
        <stop offset=".79" stop-color="#d4eaff"/><stop offset="1" stop-color="#7eabff"/>
      </linearGradient>
      <linearGradient id="rv-face" x1=".25" x2=".77" y2="1">
        <stop stop-color="#83d9ff"/><stop offset=".26" stop-color="#439dff"/>
        <stop offset=".62" stop-color="#126cff"/><stop offset="1" stop-color="#3543de"/>
      </linearGradient>
      <radialGradient id="rv-reflect" cx=".08" cy=".95" r=".84">
        <stop stop-color="#bdfaff"/><stop offset=".42" stop-color="#4fcdff" stop-opacity=".95"/>
        <stop offset=".9" stop-color="#138dff" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="rv-light" x1=".2" x2=".9" y2=".6">
        <stop stop-color="#fff" stop-opacity=".69"/><stop offset=".49" stop-color="#e7fcff" stop-opacity=".14"/>
        <stop offset="1" stop-color="#caedff" stop-opacity=".05"/>
      </linearGradient>
      <linearGradient id="rv-check" x2=".2" y2="1">
        <stop stop-color="#fff"/><stop offset=".65" stop-color="#fff"/><stop offset="1" stop-color="#cceaff"/>
      </linearGradient>
      <radialGradient id="rv-shadow">
        <stop stop-color="#2257dd" stop-opacity=".37"/><stop offset="1" stop-color="#7299ff" stop-opacity="0"/>
      </radialGradient>
      <path id="rv-shape" d="M99 12Q105 9 111 12L178 38Q188 42 188 53V96C188 153 156 193 110 215Q104 218 98 215C49 191 20 149 20 94V53Q20 43 30 39Z"/>
      <clipPath id="rv-clip"><use href="#rv-shape"/></clipPath>
    </defs>
    <ellipse cx="150" cy="239" rx="123" ry="15" fill="url(#rv-shadow)"/>
    <g transform="matrix(.94 -.075 .018 1 35 7)">
      <use href="#rv-shape" transform="translate(14 4)" fill="url(#rv-edge)" stroke="#649cf0" stroke-width="1"/>
      <use href="#rv-shape" transform="translate(10 3)" fill="url(#rv-edge)" stroke="white" stroke-opacity=".68" stroke-width="1.4"/>
      <use href="#rv-shape" transform="translate(4 2)" fill="url(#rv-edge)" stroke="#518ce9" stroke-opacity=".5"/>
      <use href="#rv-shape" fill="url(#rv-rim)" stroke="white" stroke-width="2"/>
      <use href="#rv-shape" transform="translate(5 6) scale(.95 .95)" fill="url(#rv-edge)" stroke="#5999f9" stroke-width=".7"/>
      <g transform="translate(9.4 10.5) scale(.91 .9)">
        <use href="#rv-shape" fill="url(#rv-face)" stroke="#b9e2ff" stroke-width="2"/>
        <use href="#rv-shape" fill="url(#rv-reflect)"/>
        <g clip-path="url(#rv-clip)">
          <path d="M0 0H213V35Q158 106 0 109Z" fill="url(#rv-light)"/>
          <path d="M30 174Q144 162 200 77V232H30Z" fill="#155ff5" opacity=".21"/>
          <path d="M40 186Q171 159 184 72Q186 166 104 211Z" fill="url(#rv-light)" opacity=".5"/>
          <path d="M28 112V57Q28 48 35 45L100 18" fill="none" stroke="white" stroke-width="2" opacity=".55"/>
        </g>
      </g>
      <g fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="17">
        <path d="${symbol}" stroke="#1948cf" opacity=".35" transform="translate(2 5)"/>
        <path d="${symbol}" stroke="#96c9ff" transform="translate(1 2.5)"/>
        <path d="${symbol}" stroke="url(#rv-check)"/>
      </g>
    </g>
  </svg>`;
}

const ribbons=`<svg class="ribbons" viewBox="0 0 760 260" preserveAspectRatio="none" aria-hidden="true">
  <defs>
    <linearGradient id="rv-wave" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="white" stop-opacity=".84"/><stop offset=".48" stop-color="white" stop-opacity=".14"/>
      <stop offset="1" stop-color="white" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <path d="M0 124C310 14 430 348 760 46V280H0Z" fill="url(#rv-wave)" opacity=".65"/>
  <path d="M0 238C319 243 405 19 760 134V280H0Z" fill="url(#rv-wave)" opacity=".72"/>
  <path d="M0 104C259 -6 435 384 760 75M0 185C307 249 422 31 760 146" stroke="white" fill="none" opacity=".7"/>
  <path d="M0 163C162 42 520 385 760 105V290H0Z" fill="url(#rv-wave)" opacity=".56"/>
</svg>`;

function helix(){
  const nodes=[],rungs=[];
  for(let i=0;i<54;i++){
    const phase=i*.145-.5,y=i*5-12,x=43*Math.cos(phase);
    if(i%2===0)rungs.push('<path d="M'+(90-x)+' '+y+'h'+(x*2)+'"/>');
    for(const side of [-1,1]){
      const z=side*Math.sin(phase);
      nodes.push({z,cx:90+side*x,y,fill:side===1?'violet':'blue'});
    }
  }
  return `<svg class="helix" viewBox="0 0 180 240" aria-hidden="true">
    <defs>
      <radialGradient id="rv-violet" cx=".29" cy=".19" r=".87">
        <stop stop-color="#faf6ff"/><stop offset=".5" stop-color="#b298ff"/><stop offset="1" stop-color="#7656ee"/>
      </radialGradient>
      <radialGradient id="rv-blue" cx=".3" cy=".18" r=".86">
        <stop stop-color="#ecffff"/><stop offset=".5" stop-color="#62c8ff"/><stop offset="1" stop-color="#3177fc"/>
      </radialGradient>
    </defs>
    <g transform="rotate(32 90 120)">
      <g stroke="#798aff" stroke-width="1.9" stroke-dasharray="1 4" opacity=".6">${rungs.join('')}</g>
      ${nodes.sort((a,b)=>a.z-b.z).map(({cx,y,z,fill})=>
        '<circle cx="'+cx.toFixed(1)+'" cy="'+y+'" r="'+(4.9+z*1.4).toFixed(1)+'" opacity="'+(.81+z*.19).toFixed(2)+'" fill="url(#rv-'+fill+')"/>').join('')}
    </g>
  </svg>`;
}

function table(cols,rows,blank='暂无记录'){
  return rows.length?'<div class="list"><div class="row th">'+cols.map(c=>'<span>'+c+'</span>').join('')+'</div>'+
  rows.map(row=>'<div class="row">'+row.map((v,i)=>'<div data-col="'+cols[i]+'">'+v+'</div>').join('')+'</div>').join('')+'</div>':empty(blank);
}
const report=()=>'<a class="button" href="'+apiRoot+'report?hours='+hours+'" download>'+icon('download')+'导出报告</a>';
function tests(list){
  return list.map(c=>'<div class="test">'+tag(c.ok?'通过':'失败',c.ok?'pass':'failed')+'<div><b>'+esc(c.name)+'</b><p>'+esc(c.detail)+'</p></div></div>').join('');
}
function inspection(){
  const run=state.lastRun;
  const total=run?.checks.length??0;
  const failed=run?.checks.filter(c=>!c.ok).length??0;
  const mark=!total||run.version!==state.version?'pending':failed?'alert':'pass';
  const title=!total?'等待首次巡检':mark==='pending'?'新规则待巡检':
    failed?failed+' 项检查需要复核':total+' 项检查全部通过';
  const note=!total?'启动巡检，验证商城的业务规则。':
    mark==='pending'?'当前规则为 v'+state.version+'，上次巡检对应 v'+run.version+'。':
    date(run.at)+' · 规则 v'+run.version;
  const summary=mark==='pending'?'巡检状态':failed?'需要关注':'最近巡检';
  return '<section class="card inspection '+mark+'">'+ribbons+shield(mark)+
    '<div class="inspection-copy"><div class="status">'+summary+'</div>'+
    '<h2>'+title+'</h2><p>'+note+'</p><div class="actions">'+
    button('patrol',icon('scan')+'立即巡检','','main')+
    (run?button('run',(mark==='pending'?'查看上次巡检':'查看详情')+icon('next'),'','text'):'')+'</div></div></section>';
}

function home(){
  const rules=state.rules;
  const open=rules.filter(r=>r.status!=='active'),next=open.find(r=>r.status==='ready')||open[0];
  const active=rules.length-open.length;
  const stat=(p,k,n,label)=>link(p,'<div><span>'+icon(k)+'</span>'+label+'</div><strong>'+
    n.toLocaleString('zh-CN')+'</strong>'+icon('next'),'card stat');
  return heading('安全总览','',link('traffic',icon('traffic')+'实时拦截','button')+report())+
    inspection()+
    '<a id="defense-overview" class="card" href="#traffic">'+icon('traffic')+
      '<div><b>访问防护</b><p>正在核对当前实例的防护记录…</p></div>'+icon('next')+'</a>'+
    '<div class="stats">'+stat('risks','risks',open.length,'待评估规则')+stat('memory','memory',active,'已启用规则')+
    stat('traffic','traffic',state.trend.reduce((n,b)=>n+b.n,0),'24 小时请求')+stat('history','check',state.count,'内容与发送检查')+'</div>'+
    '<div class="duo"><section class="card task"><div class="line"><h2>下一步</h2>'+(next?badge(next.status):tag('全部已启用','active'))+'</div>'+
    '<h3>'+(next?next.title:'查看已启用的规则')+'</h3><p>'+(next?next.impact:'当前规则均已启用。可在业务记忆中查看每次变更。')+'</p>'+
    '<div class="actions">'+(next?button('rule',(next.status==='ready'?'审阅并批准':'查看规则')+icon('next'),next.id,'text'):
      link('risks','查看全部规则'+icon('next'),'text'))+'</div></section>'+
    '<section class="card dna">'+helix()+'<h2>SiteDNA</h2><h3>规则版本 v'+state.version+'</h3><p>在副本中验证，保留每次变更。</p>'+
    link('memory','查看业务记忆'+icon('next'),'text')+'</section></div>'+
    '<section class="card"><div class="line"><h2>商城动态</h2>'+link('orders','全部订单'+icon('next'),'text')+'</div>'+
    (shop.products.length?ordersTable(shop.orders.slice(0,5)):empty('还没有商品。'+link('shop','添加第一件商品','text')))+'</section>';
}
function rulesPage(){
  return heading('风险与修复','下列是当前配置可加强的地方。它们不代表已发生安全事件。',button('patrol','立即巡检','','main'))+
    '<section class="card">'+search([['','全部'],['open','可加强'],['ready','待批准'],['active','已生效'],['failed','验证失败']])+'<div id="results">'+ruleRows()+'</div></section>';
}
const match=(s,status='')=>(!filter||filter===status)&&s.toLowerCase().includes(query.trim().toLowerCase());
function search(options){
  return '<div class="line filters"><select aria-label="筛选" id="filter">'+options.map(([v,t])=>'<option value="'+v+'" '+(v===filter?'selected':'')+'>'+t+'</option>').join('')+'</select><input type="search" id="search" aria-label="搜索" placeholder="'+({risks:'搜索保护规则',shop:'搜索商品名称',orders:'搜索商品、顾客或订单号'})[page]+'" value="'+esc(query)+'"></div>';
}
function ruleRows(){
  return table(['保护规则','涉及功能','当前状态','操作'],state.rules.filter(r=>match(r.area+r.title,r.status)).map(r=>[
    '<b>'+r.title+'</b><p>'+(r.status==='active'?r.rule:r.impact)+'</p>',r.area,badge(r.status),button('rule','查看详情',r.id,'text')]));
}
function ruleDetail(id){
  const r=state.rules.find(x=>x.id===id),active=r.status==='active';
  modal(r.title,badge(r.status)+'<h3>'+r.area+' · 当前版本 v'+state.version+'</h3><p>'+(active?r.rule:r.impact)+'</p>'+
  '<h3>启用后的行为</h3><div class="note">'+r.rule+'</div><p>订单归属、成交价快照和收藏隔离始终开启。规则只影响此后的操作。</p>'+
  (r.checks.length?'<h3>副本验证 · '+date(r.at)+'</h3>'+tests(r.checks):'')+
  (active?'<p>查看业务记忆可核对版本历史。</p>':'<p>审批时会重新检查数据和业务行为。应用失败会自动回滚，其他待批规则需基于新版本重新验证。</p>')+
  '<footer>'+(active?(state.undo===id?button('undo','撤回此版本',id,'warn'):button('run','查看最近巡检')):button('test','在副本中验证',id,r.status==='ready'?'':'main')+(r.status==='ready'?button('apply','批准启用',id,'main'):''))+'</footer>');
}
function memory(){
  return heading('业务记忆','每次批准或撤回都会保留一个版本。撤回只恢复规则，已发生的交易保持不变。',button('run','查看巡检'))+
  '<section class="card"><div class="line"><h2>当前规则 · v'+state.version+'</h2>'+(state.undo?button('undo','撤回上一版',state.undo,'warn'):'')+'</div>'+
  state.rules.map(r=>'<div class="test">'+badge(r.status)+'<div><b>'+r.title+'</b><p>'+r.rule+'</p></div></div>').join('')+'</section>'+
  '<section class="card"><h2>版本历史</h2>'+table(['时间','版本','操作人','详情'],state.versions.map(v=>[date(v.at),'v'+v.id,esc(v.actor||'系统'),button('version',({init:'初始化',undo:'撤回',apply:'批准'})[v.action],v.id,'text')]))+'</section>';
}

const groups={asset:'工作台资源',read:'会话与商城',dashboard:'工作台查询',write:'业务写入',account:'账号操作',review:'审核与报告',invalid:'入口校验'};
const reasons={busy:'服务繁忙',capacity:'容量保护',concurrency:'并发超限',cooldown:'冷却期内再次请求',rate:'请求频率超限',egress:'商城响应未通过校验'};
const rejections={400:'请求参数或格式无效',403:'来源校验未通过',404:'接口未开放',405:'请求方法不允许',408:'接收请求内容超时',411:'缺少有效请求长度',413:'请求内容过大',414:'请求地址过长',415:'内容类型或编码不支持',417:'请求条件不支持'};
// The server counts the whole retained window, but sends only its latest 100
// rows. Never extrapolate filtered results or infer an attack from a count.
const categories={all:'拦截总数',request:'请求校验',limit:'流量限制',egress:'响应拦截'};
const category=kind=>kind==='request'||kind==='egress'?kind:'limit';
const metricCounts=({total,counts:c})=>({
  all:total,request:c.request,limit:c.rate+c.cooldown+c.concurrency+c.busy+c.capacity,egress:c.egress
});
const profileLabel=data=>data.profile==='guarded'?'临时加严':'标准防护';
const feedData=new WeakMap();
function validFeed(data,windowHours){
  if(data?.hours!==windowHours||!['normal','guarded'].includes(data.profile)||
     !Number.isSafeInteger(data.now)||!Number.isSafeInteger(data.total)||data.total<0||
     typeof data.truncated!=='boolean'||!Array.isArray(data.latest)||data.latest.length!==Math.min(100,data.total))return false;
  const kinds=[...Object.keys(reasons),'request'];
  return kinds.every(k=>Number.isSafeInteger(data.counts?.[k])&&data.counts[k]>=0)&&
    kinds.reduce((sum,k)=>sum+data.counts[k],0)===data.total&&
    data.latest.every(e=>Number.isSafeInteger(e?.id)&&Number.isSafeInteger(e.at)&&Number.isInteger(e.status)&&
      kinds.includes(e.kind)&&Object.hasOwn(groups,e.group));
}
// Live, process-local counters and retained records have different windows.
// Never infer gateway traffic from history or turn a missing sample into zero.
const compactCount=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
function gatewayPulse(pulse){
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  if(pulse?.seconds!==60||pulse.step!==10||!count(pulse.active)||!count(pulse.uptimeSeconds)||
     !Array.isArray(pulse.buckets)||pulse.buckets.length!==6)return '';
  const metrics={received:'接收请求',blocked:'拦截',serverErrors:'5xx 响应'};
  const age=pulse.uptimeSeconds;
  const first=Math.max(0,5-Math.floor(age/10));
  const figures=[];
  for(const [key,label] of Object.entries(metrics)){
    const values=pulse.buckets.map(bucket=>bucket?.[key]);
    if(!values.every(count)||values.slice(0,first).some(Boolean))return '';
    const total=values.reduce((a,b)=>a+b,0);
    if(!count(total))return '';
    const high=Math.max(1,...values);
    const bars=values.map((n,i)=>{
      if(i<first)return '<span title="启动前">—</span>';
      const start=(5-i)*10;
      const range=i===5?'当前时段':start===age?start+' 秒前':start+'–'+Math.min(age,start+9)+' 秒前';
      const height=100*n/high;
      return '<span title="'+range+' · '+n+' 次"><svg aria-hidden="true"><rect width="100%" y="'+(100-height)+
        '%" height="'+height+'%" rx="3"/></svg>'+compactCount.format(n)+'</span>';
    }).join('');
    figures.push('<figure class="'+key+'"><figcaption><small>'+label+'</small><strong>'+
      total.toLocaleString('zh-CN')+'</strong></figcaption><div class="pulse-bars" role="img" aria-label="'+
      label+'，每 10 秒从早到晚：'+values.map((n,i)=>i<first?'启动前':n).join('、')+'">'+bars+'</div></figure>');
  }
  const elapsed=age===0?'不足 1 秒':age<60?age+' 秒':age<3600?Math.floor(age/60)+' 分钟':
    Math.floor(age/3600)+' 小时 '+Math.floor(age/60)%60+' 分钟';
  return '<div class="line"><h2>'+icon('traffic')+'网关近一分钟</h2><small>处理中 '+pulse.active+
    ' · 已运行 '+elapsed+'</small></div><div class="pulse-metrics">'+figures.join('')+'</div>'+
    '<p>每格 10 秒，最右为最新。各图独立缩放，含工作台轮询，拦截与 5xx 可重叠。'+
    (first?'“—”表示启动前。':'')+'</p>';
}
function feedAdvice(data,selected='all',matches){
  const c=matches?Object.fromEntries(matches.map(e=>[e.kind,true])):data.counts;
  if(matches&&!matches.length)return ['未匹配此请求类别','请切换请求类别或拦截类型。筛选仅覆盖最近的明细。'];
  if(selected!=='all'&&!metricCounts(data)[selected])return ['没有这类记录','请切换拦截类型或时段查看其他记录。'];
  if(selected==='all'){
    if(!data.total)return ['尚无拦截记录','这不代表没有风险。继续关注业务巡检和顾客反馈。'];
    selected=c.egress?'egress':c.busy||c.capacity?'limit':c.request?'request':'limit';
  }
  if(selected==='egress')return ['核对商城响应','校验未通过的商城数据不会返回给顾客。请在副本中核对订单归属和返回字段，修复后再验证。'];
  if(selected==='request')return ['核对访问入口','请求未交给业务处理。请按状态码核对链接、来源、提交方式和内容格式。'];
  if(c.busy||c.capacity)return ['检查服务容量','部分请求暂时无法处理。请核对服务负载与顾客反馈，确认订单状态后再重试。'];
  return ['检查请求频率','集中刷新或重复提交可能触发限制。请稍后再试，避免重复下单。'];
}
function showOverview(panel,data){
  const count=data.total.toLocaleString('zh-CN');
  const run=state.lastRun;
  const note=data.counts.egress?data.counts.egress+' 次商城响应未通过校验，优先核对订单归属':
    data.total?'建议先'+feedAdvice(data)[0]:
    !run?.checks.length||run.version!==state.version?'请按当前版本重新巡检':
    run.checks.some(c=>!c.ok)?'先复核未通过的巡检项':
    state.rules.some(r=>r.status==='ready')?'有规则待审阅，请核对副本验证结果':'继续关注业务巡检和顾客反馈';
  const limit=data.truncated?'仅统计保留记录 · ':'';
  panel.querySelector('div').innerHTML='<b>访问防护</b>'+tag(profileLabel(data),'active')+
    '<small>最近 24 小时 · '+limit+count+' 次拦截</small><p>'+note+'。'+
    (data.truncated?'部分记录未保留。':'')+'<time>'+date(data.now)+' 更新</time></p>';
}
function filterFeed(panel,reset=false){
  const data=feedData.get(panel);
  if(!data)return;
  const selected=panel.querySelector('[aria-pressed=true]').dataset.scope;
  const group=panel.querySelector('select').value;
  const rows=data.latest.filter(e=>(selected==='all'||category(e.kind)===selected)&&(!group||e.group===group));
  const [title,advice]=feedAdvice(data,selected,group?rows:null);
  panel.querySelector('.feed-guide').innerHTML=icon('check')+'<div><b>'+title+'</b><p>'+advice+'</p></div>';
  panel.querySelector('.feed-caption').textContent=(data.truncated?'部分记录未保留，统计仅覆盖现有记录。':'')+
    '最近 '+data.hours+' 小时汇总，点击数字筛选明细。拦截次数不等于攻击次数。';
  panel.querySelector('.feed-match').textContent='最近 '+data.latest.length+' 条明细 · 匹配 '+rows.length+' 条';
  const list=panel.querySelector('.feed-list');
  if(reset)list.scrollTop=0;
  const anchor=list.scrollTop>0?Array.from(list.querySelectorAll('[data-event]')).find(r=>r.getBoundingClientRect().bottom>list.getBoundingClientRect().top):null;
  const top=anchor?.getBoundingClientRect().top;
  list.innerHTML=rows.length?'<div class="feed-row feed-head"><span>拦截时间</span><span>请求类别</span><span>拦截原因</span><span>状态码</span></div>'+
    rows.map(e=>'<div class="feed-row" data-event="'+e.id+'"><time>'+date(e.at)+'</time><span>'+esc(groups[e.group])+'</span><b>'+
      esc(e.kind==='request'?rejections[e.status]:reasons[e.kind])+'</b>'+tag('HTTP '+e.status,e.kind==='egress'?'failed':'ready')+'</div>').join(''):
    empty(data.total?'最近 '+data.latest.length+' 条中没有匹配项，请调整筛选。':'最近 '+data.hours+' 小时内暂无防御拦截');
  const same=anchor&&list.querySelector('[data-event="'+anchor.dataset.event+'"]');
  if(same)list.scrollTop+=same.getBoundingClientRect().top-top;
}
function showFeed(panel,{pulse,...data}){
  const status=panel.querySelector('.feed-status');
  status.innerHTML=tag(profileLabel(data),'active')+'<small>每 5 秒更新 · '+date(data.now)+'</small>';
  panel.querySelector('.feed-warning').textContent='';
  panel.querySelector('.gateway-pulse').innerHTML=gatewayPulse(pulse);
  const previous=feedData.get(panel);
  feedData.set(panel,data);
  if(previous&&previous.truncated===data.truncated&&JSON.stringify(previous.counts)===JSON.stringify(data.counts)&&
     JSON.stringify(previous.latest)===JSON.stringify(data.latest))return;
  panel.querySelector('.feed-controls').hidden=false;
  for(const [key,n] of Object.entries(metricCounts(data))){
    panel.querySelector('[data-scope="'+key+'"] strong').textContent=n.toLocaleString('zh-CN');
  }
  filterFeed(panel);
}
function clearRecords(panel){
  feedData.delete(panel);
  if(panel.id==='defense-feed'){
    panel.querySelector('.feed-controls').hidden=true;
    for(const field of panel.querySelectorAll('.gateway-pulse,.feed-list,.feed-match,.feed-guide,.feed-caption,.feed-metrics strong'))
      field.replaceChildren();
  }
}
function feedProblem(panel,message,offline=false){
  if(panel.id==='defense-overview'){
    panel.querySelector('div').innerHTML='<b>访问防护</b>'+tag(message,'review')+
      '<p>'+(offline?'新店可用 Revive.cmd 启动独立实例。已有店铺请先查看接入向导，不会自动迁移。':'暂时无法确认拦截情况，请检查服务并刷新。')+'</p>';
    return;
  }
  const previous=feedData.get(panel);
  if(offline||!previous)clearRecords(panel);
  else panel.querySelector('.gateway-pulse').replaceChildren();
  panel.querySelector('.feed-status').innerHTML=tag(offline?'此实例未接入防御记录':message,'review');
  panel.querySelector('.feed-warning').textContent=offline?'下方仅展示商城与账号请求，不包含防御拦截。':
    previous?'下方为上次同步的记录 · '+date(previous.now):'暂时无法获取拦截记录。';
}
let feedEpoch=0;
function hideFeed(){
  feedEpoch++;
  const panel=$('#defense-feed, #defense-overview');
  if(panel){
    clearTimeout(panel.expiry);
    panel.hidden=true;
    clearRecords(panel);
    delete panel.dataset.loading;
  }
}
async function refreshFeed(){
  const overview=page==='home',panel=$(overview?'#defense-overview':'#defense-feed');
  const epoch=feedEpoch,windowHours=hours,route=target();
  // Failed navigation can leave the old panel mounted after the hash changes.
  const mounted=()=>epoch===feedEpoch&&panel.isConnected;
  const current=()=>mounted()&&hours===windowHours&&target()===route;
  if(!panel||(!overview&&(page!=='traffic'||route!=='traffic'))||!session?.user||!owner()||document.hidden||panel.dataset.loading)return;
  if(!session.defense){
    panel.hidden=false;
    clearTimeout(panel.expiry);
    feedProblem(panel,'未接入防御记录',true);
    return;
  }
  panel.dataset.loading='1';
  try{
    const response=await fetch(apiRoot+'defense?hours='+windowHours,{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Object.assign(new Error(),{status:response.status});
    const data=await response.json();
    if(!current())return;
    if(!validFeed(data,windowHours))throw Error();
    if(overview)showOverview(panel,data);
    else showFeed(panel,data);
    panel.hidden=false;
    clearTimeout(panel.expiry);
    panel.expiry=setTimeout(()=>{if(mounted())feedProblem(panel,'数据待刷新')},overview?40000:20000);
  }catch(e){
    if(!current())return;
    clearTimeout(panel.expiry);
    if(e.status===401||e.status===403){
      // Never retry a denied feed in a tight render loop if the session
      // endpoint still returns an owner. Clear the old records immediately.
      panel.hidden=false;
      clearRecords(panel);
      feedProblem(panel,'无权读取防御记录');
      verifySession().catch(error);
      return;
    }
    panel.hidden=false;
    if(e.status===404)feedProblem(panel,'未接入防御记录',true);
    else feedProblem(panel,'同步中断，正在重试');
  }finally{if(epoch===feedEpoch)delete panel.dataset.loading}
}
function traffic(){
  const period=[6,24].map(v=>'<button type="button" data-a="hours" data-v="'+v+'" aria-pressed="'+(v===hours)+'">'+v+' 小时</button>').join('');
  const scopes=Object.entries(categories).map(([key,name])=>'<button type="button" aria-pressed="'+(key==='all')+
    '" data-scope="'+key+'"><small>'+name+'</small><strong></strong></button>').join('');
  const types=Object.entries(groups).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('');
  return heading('访问防护','Revive 防御层 · 仅店主可见','<div class="period" role="group" aria-label="统计时段">'+period+'</div>')+
    '<section class="card" id="defense-feed"><section class="gateway-pulse" aria-label="网关近一分钟"></section>'+
    '<div class="line"><h2>'+icon('risks')+'实时拦截</h2><div class="feed-status">正在同步…</div></div>'+
    '<p class="feed-warning" role="status"></p><div class="feed-controls" hidden>'+
    '<div class="feed-metrics" role="group" aria-label="按拦截类型筛选最近记录">'+scopes+'</div>'+
    '<p class="feed-caption"></p><div class="feed-guide"></div>'+
    '<div class="line"><small class="feed-match" role="status"></small>'+
    '<select aria-label="筛选请求类别"><option value="">全部请求类别</option>'+types+'</select></div></div>'+
    '<div class="feed-list" tabindex="0" role="region" aria-label="最近拦截记录"></div></section>'+
    '<div id="business">'+businessTraffic()+'</div>';
}
// Use the same precision as the rolling [start, end) buckets in server.mjs.
const trafficClock=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hourCycle:'h23',
  hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3});
const trafficTime=ms=>trafficClock.format(ms).replace(' ','\u00a0');
function hourInfo(index){
  const item=state.trend[index];
  const end=index===state.trend.length-1?state.now:state.trend[index+1].at;
  return {time:trafficTime(item.at)+' – '+trafficTime(end),requests:'请求 '+item.n+' 次',denied:'拒绝 '+item.denied+' 次'};
}
function showHour(chart,index){
  if(!chart.isConnected||index<0||index>=state.trend.length)return;
  const {time,requests,denied}=hourInfo(index);
  const detail=chart.previousElementSibling;
  detail.children[0].textContent=time;
  detail.children[1].textContent=requests;
  detail.children[2].textContent=denied;
  chart.querySelector('.current')?.classList.remove('current');
  chart.querySelectorAll('g')[index].classList.add('current');
  chart.setAttribute('aria-valuenow',index+1);
  chart.setAttribute('aria-valuetext',[time,requests,denied].join('，'));
}
function businessSummary(){
  const total=state.trend.reduce((n,x)=>n+x.n,0),bad=state.trend.reduce((n,x)=>n+x.denied,0);
  return '<h2>商城与账号 · '+total+' 次请求</h2>'+tag('业务拒绝 '+bad+' 次','ready');
}
function businessBars(){
  const high=Math.max(1,...state.trend.map(x=>x.n));
  return state.trend.map((x,i)=>{
    const h=Math.round(130*x.n/high),d=Math.round(130*x.denied/high);
    const left=i*28+4;
    return '<g'+(i===state.trend.length-1?' class="current"':'')+'>'+
      '<rect class="slot" x="'+left+'" y="10" width="20" height="130" rx="4"/>'+
      '<rect class="requests" x="'+left+'" y="'+(140-h)+'" width="20" height="'+h+'" rx="3"/>'+
      '<rect class="rejections" x="'+left+'" y="'+(140-d)+'" width="20" height="'+d+'"/></g>';
  }).join('');
}
function businessRange(){
  return '<small>'+trafficTime(state.trend[0].at)+'</small><small>'+trafficTime(state.now)+'</small>';
}
function businessRequests(){
  return '<h2>最近业务请求 · 最多 100 条</h2><p>工作台自动刷新不计入。业务拒绝和服务错误单独显示。</p>'+table(['时间','接口','状态码','结果'],state.traffic.map(r=>[trafficTime(r.at),esc(r.endpoint),r.status,r.status<400?tag('成功','pass'):r.status>=500?tag('服务错误','failed'):[401,403,429].includes(r.status)?tag('业务拒绝','ready'):tag('请求未完成')]));
}
function refreshBusiness(chart){
  // Keep the slider itself mounted. The buckets roll with the current time,
  // so preserve the selected position within the same reporting window.
  const selected=Number(chart.getAttribute('aria-valuenow'))-1;
  $('#business-summary').innerHTML=businessSummary();
  chart.innerHTML=businessBars();
  showHour(chart,selected);
  $('#business-range').innerHTML=businessRange();
  $('#business-requests').innerHTML=businessRequests();
}
function businessTraffic(){
  const {time,requests,denied}=hourInfo(state.trend.length-1);
  return '<section class="card"><div id="business-summary" class="line">'+businessSummary()+'</div>'+
    '<div class="hour-detail"><time>'+time+'</time><span>'+requests+'</span><span>'+denied+'</span></div>'+
    '<svg class="chart" viewBox="0 0 '+(state.hours*28)+' 152" preserveAspectRatio="none" tabindex="0" role="slider" '+
    'aria-label="按小时查看请求" aria-valuemin="1" aria-valuemax="'+state.hours+'" aria-valuenow="'+state.hours+'" '+
    'aria-valuetext="'+[time,requests,denied].join('，')+'">'+businessBars()+'</svg>'+
    '<div id="business-range" class="line">'+businessRange()+'</div>'+
    '<p>每格一小时，含起点、不含终点。点按或用方向键查看，橙色为权限或限频拒绝（401、403、429）。</p></section>'+
    '<section class="card" id="business-requests">'+businessRequests()+'</section>';
}
function historyPage(){
  return heading('操作记录','页面显示最近 100 条操作和 50 次检查。JSON 报告包含全部操作和检查，以及最近 '+hours+' 小时的业务请求，不含网关拦截记录。',report()+button('txt','导出 TXT'))+
  '<section class="card"><h2>内容与发送检查</h2>'+table(['时间','类型','检查方式','结论'],state.inspections.map(r=>[date(r.at),r.kind==='content'?'内容':'发送前',esc(r.engine),button('findings',badge(r.level),r.id,'plain')]))+'</section>'+
  '<section class="card"><h2>工作台日志</h2>'+table(['时间','操作人','操作','说明'],state.activity.map(r=>[date(r.at),esc(r.actor),esc(r.kind),esc(r.detail)]))+'</section>';
}
function checks(){
  const send=page==='send';
  return heading(names[page],'只返回检查建议，不会发送消息或自动批准任何操作。',link('settings',icon('settings')+'AI 模型配置','button'))+
  '<div class="duo"><form class="card" id="check">'+(send?'<label>接收方<select name="recipient"><option value="external">组织外部</option><option value="internal">组织内部</option></select></label><fieldset><legend>拟发送的字段</legend>'+
    Object.entries({name:'姓名',email:'邮箱',phone:'电话',address:'地址',order:'订单',amount:'金额',note:'备注'}).map(([v,t])=>'<label class="inline"><input type="checkbox" name="fields" value="'+v+'">'+t+'</label>').join('')+'</fieldset>':'')+
    '<label>待检查内容<textarea rows="7" name="text" maxlength="16384" placeholder="输入留言、指令或报告内容" '+(send?'':'required')+'></textarea></label>'+
    '<label>导入纯文本<input type="file" id="file" accept=".txt,text/plain"></label>'+
    (session.ai?'<label class="inline"><input type="checkbox" name="ai">本次使用 AI 复核</label><p>勾选后会将自动脱敏后的内容交给已配置的模型。自动识别可能遗漏隐私，请先手动移除敏感信息。</p>':'<p>AI 复核未启用。仅使用内置规则，不会向外部模型发送内容。</p>')+
    '<button class="main">开始检查</button><p class="error" role="alert"></p></form>'+
    '<section class="card" id="result" aria-live="polite"><h2>检查结果</h2><p>数据库只保存结论和提示，不保存正文或文件。</p></section></div>';
}
function settings(){
  return heading('系统设置')+
    '<div class="duo ai-layout"><section class="card" id="ai-panel"><h2>AI 模型配置</h2><p role="status">正在读取配置…</p><p class="error" role="alert"></p></section>'+
    '<section class="card"><h2>使用 AI 复核</h2><p>启用后，每次检查仍需手动勾选「本次使用 AI 复核」。未勾选时只使用内置规则。</p>'+
    '<div class="note">模型会收到自动脱敏后的内容。自动脱敏可能有遗漏，请先移除敏感信息。</div>'+
    '<div class="actions">'+link('check',icon('check')+'内容检查','button')+link('send',icon('send')+'发送前检查','button')+'</div></section></div>';
}
function settingsForm(c){
  const status=!c.configured?tag('未配置'):c.enabled?tag('已启用','active'):tag('已停用','ready');
  return '<div class="line"><h2>AI 模型配置</h2>'+status+'</div>'+
    (c.environment?'<p>'+(c.configured?'删除配置后将恢复使用运维配置的模型。':'当前使用运维配置的模型。保存后将以此处的设置为准。')+'</p>':'')+
    '<form id="ai-settings" autocomplete="off" data-revision="'+esc(c.revision)+'" data-environment="'+c.environment+'"><fieldset>'+
    '<label>DeepSeek 模型<select name="model">'+c.models.map(m=>'<option'+(m===c.model?' selected':'')+'>'+esc(m)+'</option>').join('')+'</select></label>'+
    '<label>官方接口地址<input readonly value="'+esc(c.url)+'"></label>'+
    '<div class="line"><label for="ai-key">API 密钥</label><a class="text" href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">获取密钥 ↗</a></div>'+
    '<input id="ai-key" name="key" type="password" autocomplete="off" spellcheck="false" placeholder="'+(c.configured?'已保存，留空沿用原密钥':'请输入 DeepSeek API 密钥')+'" '+(c.configured?'':'required')+'>'+
    '<label class="inline"><input name="enabled" type="checkbox" role="switch" '+(!c.configured||c.enabled?'checked':'')+'>启用 AI 复核</label>'+
    '<p>测试连接会调用一次付费模型，不保存设置。保存后立即生效，不会自动测试。</p>'+
    '<div class="actions"><button class="main" value="save">保存配置</button><button value="test">测试连接</button>'+
    (c.configured?button('removeAI','删除配置','','warn'):'')+'</div></fieldset>'+
    '<p role="status"></p><p class="error" role="alert"></p></form>';
}
async function submitAI(form,action){
  const fields=form.elements, status=form.querySelector('[role="status"]');
  form.querySelector('.error').textContent='';
  status.textContent={test:'正在测试连接…',save:'正在保存…',remove:'正在删除…'}[action];
  form.querySelector('fieldset').disabled=true;
  try{
    const result=await api('ai-settings',{action,revision:+form.dataset.revision,model:fields.model.value,
      key:action==='remove'?'':fields.key.value.trim(),enabled:fields.enabled.checked});
    if(action==='test'){status.textContent=result.message;return}
    fields.key.value='';
    await render();
    toast(result.message);
  }catch(e){
    status.textContent='';
    throw e;
  }finally{form.querySelector('fieldset').disabled=false}
}
// One opaque marker per intent. Different tabs must not overwrite each other.
// The marker is not proof of purchase: only the member's shop response is.
const orderPrefix=user=>'revive.order.'+user.id+'.';
function orderKeys(user){
  if(user?.role!=='member')return [];
  const prefix=orderPrefix(user);
  try{
    return Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(k.slice(prefix.length)));
  }catch{return []}
}
function removeMarker(key){
  try{localStorage.removeItem(key)}catch{toast('未能清除本机核对记录。')}
}
function confirmedOrder(user,key){
  return shop?.orders.find(o=>o.uid===user.id&&o.operationId&&orderPrefix(user)+o.operationId===key);
}
let notice;
function showOrderCheck(checking=false){
  const user=session?.user;
  notice=null;
  $('#order-recovery')?.remove();
  if(!page||user?.role!=='member'||!$('main>header'))return;
  // Surface unresolved attempts before confirmed receipts.
  for(const key of orderKeys(user)){
    notice={key,order:confirmedOrder(user,key)};
    if(!notice.order)break;
  }
  if(!notice)return;
  const {order}=notice;
  const status=checking?'checking':order?'found':'pending';
  const title=checking?'正在核对订单…':order?'已确认订单 #'+order.id:'订单待核对';
  const detail=checking?'只查询订单，不会再次下单。':order?
    esc(order.name)+' · '+money(order.cents)+' · '+badge(order.status):
    '暂时无法确认是否下单成功。请稍后重新核对，先不要重复购买。';
  const actions=checking?'':order?
    button('orderDetail','查看详情',order.id)+button('dismissOrder','关闭','','text'):
    button('checkOrder','重新核对','','main')+button('forgetOrder','停止核对','','text');
  $('main>header').insertAdjacentHTML('afterend','<section id="order-recovery" role="status" class="card line" data-state="'+status+'">'+
    '<div><h2>'+icon(checking?'refresh':order?'done':'orders')+title+'</h2><p>'+detail+'</p></div><div class="actions">'+actions+'</div></section>');
}
async function checkOrder(acceptedKey){
  const previous=session;
  dialog.close();
  showOrderCheck(true);
  try{await render(false,deadline(12000))}
  catch(e){
    if(e.status===401||!sameLogin(session,previous))throw e;
  }
  if(!sameLogin(session,previous))return;
  // Do not discard the marker if the acknowledgment arrived but the
  // subsequent read failed. There is no write retry on any error path.
  if(acceptedKey){
    const order=confirmedOrder(previous.user,acceptedKey);
    if(order){removeMarker(acceptedKey);toast('已创建订单 #'+order.id)}
  }
  showOrderCheck();
}
async function placeOrder({id,version}){
  const previous=session;
  showOrderCheck();
  if(notice&&!notice.order)return checkOrder();
  let operationId,key;
  try{
    operationId=crypto.randomUUID();
    key=orderPrefix(previous.user)+operationId;
    localStorage.setItem(key,'1');
    if(localStorage.getItem(key)!=='1')throw Error();
  }catch{
    $('#drawer .error').textContent='无法保存订单核对信息，尚未下单。请允许此站点使用本机存储。';
    return;
  }
  let accepted=false;
  try{
    await api('order',{id,version,operationId},deadline(15000));
    accepted=true;
  }catch(e){
    if([400,401,403,404,409,411,413,415,422,429].includes(e.status)){
      removeMarker(key);
      if(sameLogin(session,previous))throw e;
      return;
    }
  }
  if(sameLogin(session,previous))await checkOrder(accepted?key:null);
}
function products(){
  const member=!owner();
  return heading(member?'Revive 商城':'商品管理',member?'每次下单扣减一件库存。当前商城不涉及付款。':'新增商品后，在另一个浏览器或隐私窗口注册顾客，体验下单。',member?'':button('product','＋ 新增商品','','main'))+
  '<section class="card">'+search(member?[['','全部商品'],['saved','我的收藏']]:[['','全部商品'],['yes','在售'],['no','已下架']])+'<div id="results">'+productRows()+'</div></section>';
}
function productRows(){
  return table(['商品','单价','库存','操作'],shop.products.filter(p=>match(p.name,owner()?(p.active?'yes':'no'):(shop.favorites.includes(p.id)?'saved':''))).map(p=>[
    '<b>'+esc(p.name)+'</b> '+(!p.active?tag('下架'):''),money(p.cents),p.stock,owner()?button('product','编辑商品',p.id,'text'):button('favorite',shop.favorites.includes(p.id)?'取消收藏':'收藏',p.id,'text')+(p.stock?button('buy','下单',p.id,'main'):tag('售罄'))]),'暂无符合条件的商品');
}
function editProduct(v){
  const p=shop.products.find(x=>x.id===+v);
  modal(p?'编辑商品':'新增商品','<form id="product" data-id="'+v+'"><label>商品名称<input name="name" required maxlength="80" value="'+esc(p?.name)+'"></label><label>价格（元）<input name="price" type="number" min="0.01" max="1000000" step="0.01" value="'+(p?(p.cents/100).toFixed(2):'')+'" required></label><label>库存（件）<input name="stock" type="number" min="0" max="1000000" value="'+(p?.stock??'')+'" required></label><label class="inline"><input name="active" type="checkbox" role="switch" '+(p&&!p.active?'':'checked')+'>上架销售</label><footer><button class="main">保存商品</button></footer></form>');
}
function ordersTable(rows){
  return table(['商品与订单','金额','订单状态','操作'],rows.map(o=>[
    '<b>'+esc(o.name)+'</b><p>#'+o.id+' · '+esc(o.customer)+' · '+date(o.at)+'</p>',money(o.cents),badge(o.status)+(o.check?'<p>说明 '+badge(o.check.level)+'</p>':''),button('orderDetail','查看订单',o.id,'text')]),'暂无符合条件的订单');
}
function matchingOrders(){return shop.orders.filter(o=>match(o.name+' '+o.customer+' #'+o.id,o.status))}
function orderRows(){return ordersTable(matchingOrders())}
function orders(){
  return heading('订单与退货','订单保留成交价。退货经店主批准后恢复库存，不涉及资金结算。',button('csv','导出筛选结果')+(owner()?button('batch','批量检查退货单','','main'):''))+
    '<section class="card">'+search([['','全部订单'],...['placed','requested','returned','declined'].map(k=>[k,labels[k]])])+'<div id="results">'+orderRows()+'</div></section>';
}
function orderDetail(v){
  const o=shop.orders.find(o=>o.id===+v);
  modal('订单 #'+o.id,badge(o.status)+'<h3>'+esc(o.name)+' · '+money(o.cents)+'</h3><p>'+esc(o.customer)+' · '+date(o.at)+'</p>'+
    (o.reason?'<h3>退货说明</h3><div class="note">'+esc(o.reason)+'</div>':'')+
    (o.check?'<h3>说明检查 '+badge(o.check.level)+'</h3><p>'+date(o.check.at)+' · 内置规则</p>'+o.check.findings.map(f=>'<p>'+esc(f)+'</p>').join('')+'<p>只检查说明内容，退货仍由店主决定。</p>':'')+
    (owner()&&o.status==='requested'?'<footer>'+button('decline','拒绝退货',v)+button('accept','同意退货',v,'main')+'</footer>':
     !owner()&&o.status==='placed'?'<form id="return" data-id="'+v+'"><label>退货说明<textarea name="reason" maxlength="500" required placeholder="请勿填写联系方式"></textarea></label><button>申请退货</button></form>':''));
}
function customers(){
  return heading('顾客','仅显示 Revive 商城注册的顾客账号。')+'<section class="card">'+table(['用户名','编号','累计订单','退货待处理'],shop.customers.map(u=>{
    const orders=shop.orders.filter(o=>o.uid===u.id);
    return [esc(u.name),'#'+u.id,orders.length,orders.filter(o=>o.status==='requested').length];
  }))+'</section>';
}
function saveText(filename,text){
  const url=URL.createObjectURL(new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.download=filename;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function exportCSV(){
  const csv=value=>'"'+String(value).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
  const rows=matchingOrders().map(o=>[o.id,o.name,o.customer,(o.cents/100).toFixed(2),labels[o.status],date(o.at)]);
  saveText('Revive-orders.csv',[['订单号','商品','账号','金额','状态','时间'],...rows].map(r=>r.map(csv).join(',')).join('\r\n'));
}
const pages={home,risks:rulesPage,memory,traffic,history:historyPage,shop:products,orders,customers,check:checks,send:checks,settings};
function target(){return location.hash.slice(1)}
// Only the owner's traffic and history pages share a selection. The overview
// remains a 24-hour snapshot. Keep this preference in the current tab only.
let reportHours=24,requestedHours=null,rendering=false;
function sameLogin(a,b){
  return a?.user?.id===b?.user?.id&&a?.user?.role===b?.user?.role&&a?.viewTag===b?.viewTag;
}
function resetWorkspace(next){
  // Expiration is not logout. A returning customer can still reconcile; a
  // different login can only read markers in its own account namespace.
  if(next.user&&session?.user?.id!==next.user.id)orderKeys(session?.user).forEach(removeMarker);
  $('#toast').hidden=true;
  page=state=shop=pending=notice=null;session=next;
  requestedHours=null;reportHours=hours=24;
  dialog.close();dialog.innerHTML='';app.innerHTML='';
}
function requireRefresh(next){
  resetWorkspace(next);
  app.innerHTML='<main>'+heading('暂时无法核对账号','请刷新后再核对订单，不要重复下单。',button('refresh','刷新'))+'</main>';
}
// Another tab may replace the login while a report link is already on screen.
// Refresh the page and let the owner confirm the new range before downloading.
async function canExport(){
  const seq=serial,route=target();
  if(Object.hasOwn(pages,route)&&page!==route){
    toast('页面正在切换，请核对时段后再导出。');
    return false;
  }
  const current=await api('session');
  if(seq!==serial||route!==target())return false;
  if(current.user?.role==='owner'&&sameLogin(session,current))return true;
  await render();
  toast('登录状态已变化，请核对账号和时段后重新导出。');
  return false;
}
async function render(quiet=false,signal){
  // A timer must not supersede navigation or an explicit time range change.
  if(quiet&&rendering)return;
  const seq=++serial;
  rendering=true;
  try{await draw(seq,quiet,signal)}
  catch(e){
    if(seq!==serial)return;
    requestedHours=null; // keep the last successfully displayed range
    if(orderKeys(session?.user).length&&e.status!==401)return requireRefresh(session);
    throw e;
  }finally{if(seq===serial)rendering=false}
}
async function draw(seq,quiet,signal){
  const s=await api('session',null,signal);
  if(seq!==serial)return;
  if(!sameLogin(session,s)){
    quiet=false;
    resetWorkspace(s);
  }
  if(!s.user){
    session=s;state=shop=null;
    dialog.close();app.innerHTML=login(target()==='register');return;
  }
  const admin=s.user.role==='owner';
  let p=target();
  if(!Object.hasOwn(pages,p)||(!admin&&!['shop','orders'].includes(p)))p=admin?'home':'shop';
  if(p!==page){filter=query='';dialog.close()}
  const ranged=p==='traffic'||p==='history';
  const nextHours=ranged?(requestedHours??reportHours):24;
  const checking=orderKeys(s.user).length>0;
  const [data,store]=await Promise.all([
    admin&&!['shop','orders','customers','send','check','settings'].includes(p)?api('state?hours='+nextHours):null,
    ['home','shop','orders','customers'].includes(p)?api(p==='home'?'shop?view=overview':'shop',null,
      signal||(checking?deadline(12000):undefined)).catch(e=>{
        if(!checking||e.status===401)throw e;
        return null; // Keep the pending notice usable when shop is offline.
      }):null]);
  if(seq!==serial || (quiet&&(dialog.open||busy)))return;
  if(!admin&&store&&(store.customers.length||store.orders.some(o=>o.uid!==s.user.id||o.customer!==s.user.name)))
    return requireRefresh(s);
  if(checking&&store){
    // Another tab can change the cookie while the shop response is in flight.
    const current=await api('session',null,signal||deadline(12000));
    if(seq!==serial)return;
    if(!sameLogin(s,current))return requireRefresh(current);
  }
  if(quiet&&document.activeElement.matches('button,input,select,textarea,a')&&!document.activeElement.closest('.feed-controls')){
    session=s;
    if(page==='home'&&p===page)refreshFeed();
    return;
  }
  const chart=quiet&&page==='traffic'&&p===page&&hours===nextHours&&$('#business .chart');
  page=p;session=s;state=data;shop=store;hours=nextHours;
  if(ranged){reportHours=hours;requestedHours=null}
  // A time range read can finish while the compact navigation is open.
  if(!quiet&&!dialog.querySelector('nav'))dialog.close();
  if(chart){refreshBusiness(chart);return}
  const content=checking&&!store?heading(p==='shop'?'Revive 商城':names[p]):pages[p]();
  if(quiet&&$('main')&&$('.shell')){
    const overview=p==='home'&&$('#defense-overview');
    $('main').innerHTML=content;
    if(p==='home'){
      if(overview)$('#defense-overview').replaceWith(overview);
      refreshFeed();
    }
    return;
  }
  app.innerHTML='<div class="shell"><aside>'+nav()+'</aside><div class="body">'+
    '<div class="bar"><div>'+(backToSite()||icon('shop'))+demoLink()+'<b>Revive 商城</b>'+tag(s.online?'在线服务':'本机服务','active')+'</div>'+
    '<div><small>'+(admin?'店主':'顾客')+' · '+esc(s.user.name)+'</small>'+
    '<div class="tools">'+button('refresh',icon('refresh')+'刷新','','text')+button('logout',icon('exit')+'退出','','plain')+'</div></div></div>'+
    compactNav()+'<main>'+content+'</main></div></div>';
  if(!admin)showOrderCheck();
  document.title=names[p]+' · Revive';
  if(p==='traffic'||p==='home')refreshFeed();
  if(p==='settings'){
    const panel=$('#ai-panel');
    try{
      const config=await api('ai-settings');
      if(seq===serial)panel.innerHTML=settingsForm(config);
    }catch(e){
      if(seq!==serial)return;
      panel.querySelector('[role="status"]').innerHTML=button('refresh','重新加载');
      throw e;
    }
  }
}

function error(e){
  if(e.status===401&&session?.user){location.reload();return}
  const msg=e.status?e.message:'无法完成请求，请检查网络连接并刷新页面。';
  const area=dialog.open?$('#drawer .error'):$('#app .error');
  if(area){area.textContent=msg;area.scrollIntoView({block:'nearest'})}
  else if(!$('.shell'))app.innerHTML='<main>'+backToSite()+'<h2>连接失败</h2><p>'+esc(msg)+'</p>'+button('refresh','重新连接')+'</main>';
  else toast(msg);
  if(!e.status)console.error(e);
}
async function lock(fn){
  if(busy)return;
  busy=true;
  try{await fn()}catch(e){error(e)}finally{busy=false}
}
async function change(action,input){
  const result=await api(action,input);
  dialog.close();
  await render();toast(result.message||'已完成');
  return result;
}
let pending;
function confirmAction(title,detail,fn){
  pending=fn;
  modal(title,'<div class="note">'+esc(detail)+'</div><footer>'+button('close','取消')+button('confirm','确认','','main')+'</footer>');
}
async function click(a,v){
  switch(a){
    case 'nav':return modal('工作台',nav());
    case 'close':return dialog.close();
    case 'refresh':return render();
    case 'removeAI':{
      const fallback=$('#ai-settings').dataset.environment==='true';
      return confirmAction('删除 DeepSeek 配置？','将删除已保存的密钥和模型设置。'+(fallback?'之后将恢复使用运维配置的模型。':'之后仅使用内置规则。'),
        ()=>{dialog.close();return submitAI($('#ai-settings'),'remove')});
    }
    case 'logout':
      await api('logout',{});
      orderKeys(session?.user).forEach(removeMarker);
      $('#toast').hidden=true;
      serial++;session=state=shop=page=pending=notice=null;
      requestedHours=null;reportHours=hours=24;rendering=false;
      dialog.close();dialog.innerHTML='';app.innerHTML='';
      history.replaceState(null,'','/revive');return render();
    case 'patrol':await change('patrol',{});return click('run');
    case 'run':return modal('最近巡检 · v'+state.lastRun.version,'<p>'+date(state.lastRun.at)+' · 业务数据检查使用内存副本，场景测试使用隔离样本。</p>'+tests(state.lastRun.checks));
    case 'rule':return ruleDetail(v);
    case 'test':await change('policy',{action:a,name:v,version:state.version});return ruleDetail(v);
    case 'apply':case 'undo':{
      const version=state.version,r=state.rules.find(x=>x.id===v);
      return confirmAction(a==='apply'?'启用「'+r.title+'」？':'撤回「'+r.title+'」？',
        a==='apply'?r.rule+' 将立即影响Revive 商城。':'恢复上一版配置，保留已发生的交易和操作记录。',
        ()=>change('policy',{action:a,name:v,version}));
    }
    case 'version':{
      const r=state.versions.find(x=>x.id===+v);
      return modal('规则版本 v'+v,'<p>'+date(r.at)+'</p>'+state.rules.map(x=>'<div class="test">'+tag(r.data[x.id]?'启用':'关闭',r.data[x.id]?'pass':'')+x.title+'</div>').join('')+tests(r.results));
    }
    case 'findings':return modal('检查提示',state.inspections.find(x=>x.id===+v).findings.map(t=>'<p>'+esc(t)+'</p>').join(''));
    case 'product':return editProduct(v);
    case 'orderDetail':return orderDetail(v);
    case 'checkOrder':return checkOrder();
    case 'dismissOrder':
      removeMarker(notice.key);
      return showOrderCheck();
    case 'forgetOrder':{
      const {key}=notice;
      return confirmAction('停止核对订单？','只移除本机提示，不会取消已经成立的订单。请先查阅订单记录或联系店主，避免重复下单。',()=>{
        removeMarker(key);dialog.close();showOrderCheck();
        return render();
      });
    }
    case 'buy':{
      showOrderCheck();
      if(notice&&!notice.order)return checkOrder();
      const p=shop.products.find(x=>x.id===+v);
      return confirmAction('确认下单？',p.name+' × 1  ·  '+money(p.cents)+'。将扣减库存，不产生付款。',()=>placeOrder(p));
    }
    case 'favorite':return change('favorite',{id:+v,saved:!shop.favorites.includes(+v)});
    case 'accept':case 'decline':return confirmAction('处理退货 #'+v,a==='accept'?'同意退货并恢复一件库存？':'确定拒绝这次退货？',()=>change('decision',{id:+v,accept:a==='accept'}));
    case 'confirm':return pending();
    case 'csv':return exportCSV();
    case 'batch':{
      const ids=matchingOrders().filter(o=>o.status!=='placed').map(o=>o.id);
      if(!ids.length)return toast('当前筛选结果没有退货单。');
      let start=0;
      for(;start<ids.length;start+=100)await api('review-returns',{ids:ids.slice(start,start+100)});
      await render();
      const count=shop.orders.filter(o=>ids.includes(o.id)&&o.check?.level!=='pass').length;
      return modal('退货说明检查','<h3>'+ids.length+' 笔已检查，'+count+' 笔建议复核</h3><p>按当前筛选结果检查退货说明，未调用外部模型。可打开订单查看各项提示。</p>');
    }
    case 'txt':{
      if(!await canExport())return;
      const data=await api('report?hours='+hours);
      return saveText('Revive.txt',['Revive 工作台报告 · '+date(data.now),'版本 v'+data.version,
        ...data.rules.map(r=>r.title+' · '+labels[r.status]),...data.lastRun.checks.map(r=>(r.ok?'通过':'失败')+' · '+r.name+' · '+r.detail),
        ...data.activity.map(r=>date(r.at)+' · '+r.actor+' · '+r.kind+' · '+r.detail)].join('\r\n'));
    }
  }
}
function readChart(event){
  const chart=event.target.closest('.chart');
  if(!chart||!state?.trend)return;
  const bounds=chart.getBoundingClientRect();
  const index=Math.floor((event.clientX-bounds.left)*state.trend.length/bounds.width);
  if(index+1!==Number(chart.getAttribute('aria-valuenow')))showHour(chart,index);
}
document.addEventListener('pointermove',event=>{
  if(event.pointerType==='mouse')readChart(event);
});
document.addEventListener('pointerdown',readChart);
document.addEventListener('keydown',event=>{
  const chart=event.target;
  if(!chart.matches('.chart')||!state?.trend)return;
  const i=Number(chart.getAttribute('aria-valuenow'))-1;
  const positions={Home:0,End:state.trend.length-1,ArrowLeft:i-1,ArrowRight:i+1,ArrowDown:i-1,ArrowUp:i+1};
  if(!Object.hasOwn(positions,event.key))return;
  event.preventDefault();
  showHour(chart,positions[event.key]);
});
document.addEventListener('click',e=>{
  const download=e.target.closest('main header a[download]');
  if(download){
    e.preventDefault();
    lock(async()=>{
      // Keep the browser's native download and server-provided filename.
      if(await canExport()&&download.isConnected)download.cloneNode(false).click();
    });
    return;
  }
  const scope=e.target.closest('.feed-metrics [data-scope]');
  if(scope){
    const panel=scope.closest('#defense-feed');
    for(const item of panel.querySelectorAll('[data-scope]'))item.setAttribute('aria-pressed',item===scope);
    filterFeed(panel,true);
    return;
  }
  const b=e.target.closest('[data-a]');
  if(b?.dataset.a==='hours'){
    // Record intent before the first await. Hash navigation and newer clicks
    // can take over without blocking the mobile menu or a second choice.
    if(!busy&&page==='traffic'&&target()==='traffic'){
      requestedHours=Number(b.dataset.v);
      render().catch(error);
    }
    return;
  }
  if(b)lock(()=>click(b.dataset.a,b.dataset.v));
  if(e.target.closest('dialog a'))dialog.close();
  if(e.target.closest('.dock a[aria-current="page"]'))window.scrollTo(0,0);
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='ai-settings')return lock(()=>submitAI(e.target,e.submitter?.value||'save'));
  const form=e.target,fd=new FormData(form),data=Object.fromEntries(fd),id=+form.dataset.id;
  lock(async()=>{
    if(['login','register','setup'].includes(form.id)){
      await api(form.id,data);
      if(!['settings','traffic'].includes(target()))history.replaceState(null,'','/revive');
      return render();
    }
    if(form.id==='product'){
      const p=shop.products.find(x=>x.id===id);
      return change('product',{id:id||null,version:p?.version,name:data.name,stock:+data.stock,cents:Math.round(+data.price*100),active:fd.has('active')});
    }
    if(form.id==='return')return change('return',{id,reason:data.reason});
    if(form.id==='check'){
      form.querySelector('.error').textContent='';
      const target=$('#result');
      target.innerHTML='<h2>正在检查…</h2>';
      try{
        const r=await api('check',{kind:page==='send'?'send':'content',text:data.text,fields:fd.getAll('fields'),recipient:data.recipient,ai:fd.has('ai')});
        target.innerHTML='<div class="line"><h2>检查结果</h2>'+badge(r.level)+'</div><p>'+esc(r.engine)+'</p>'+r.findings.map(f=>'<div class="note">'+esc(f)+'</div>').join('')+
          (r.redacted?'<label>脱敏预览<textarea rows="6" readonly>'+esc(r.redacted)+'</textarea></label>':'');
      }catch(err){target.innerHTML='<h2>未完成检查</h2>';throw err}
      finally{if(form.elements.ai)form.elements.ai.checked=false}
    }
  });
});
document.addEventListener('input',e=>{
  if(e.target.form?.id==='ai-settings'){
    e.target.form.querySelector('[role="status"]').textContent='';
    e.target.form.querySelector('.error').textContent='';
  }
  if(!['search','filter'].includes(e.target.id))return;
  query=$('#search').value;filter=$('#filter').value;
  $('#results').innerHTML=({risks:ruleRows,shop:productRows,orders:orderRows})[page]();
});
document.addEventListener('change',e=>{
  if(e.target.matches('.feed-controls select'))filterFeed(e.target.closest('#defense-feed'),true);
  if(e.target.id==='file'&&e.target.files.length)lock(async()=>{
    const f=e.target.files[0],input=e.target.form.elements.text;
    if(f.size>65536)throw Object.assign(new Error('文件过大，请使用 64 KB 以内的纯文本。'),{status:400});
    input.value=await f.text();
  });
});
function clearDraftKey(){if($('#ai-key'))$('#ai-key').value=''}
addEventListener('pagehide',clearDraftKey);
addEventListener('storage',e=>{
  const user=session?.user;
  if(!busy&&user?.role==='member'&&e.key?.startsWith(orderPrefix(user)))showOrderCheck();
});
addEventListener('hashchange',()=>{clearDraftKey();$('#toast').hidden=true;window.scrollTo(0,0);render().catch(error)});
async function verifySession(){
  if(document.hidden||busy||!session)return;
  const previous=session,seq=serial;
  const s=await api('session');
  if(session!==previous||seq!==serial)return;
  if(!sameLogin(session,s)||s.setup!==session.setup)await render();
  else session.defense=s.defense;
}
addEventListener('pagehide',hideFeed);
addEventListener('pageshow',e=>{if(e.persisted)render().catch(error)});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){hideFeed();return}
  verifySession().then(refreshFeed).catch(error);
});
setInterval(()=>{if(page==='traffic'&&!busy&&!dialog.open)refreshFeed()},5000);
setInterval(()=>{
  if(!document.hidden&&!busy&&!dialog.open&&session?.user&&['home','traffic','history','memory'].includes(page))
    render(true).catch(error);
  else verifySession().catch(error);
},15000);
render().catch(error);
