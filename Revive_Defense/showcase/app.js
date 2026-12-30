'use strict';
const el=id=>document.getElementById(id);
const storage='revive.guest.v1';
const dialog=document.querySelector('dialog');
let key=sessionStorage.getItem(storage),state={step:1,revision:0},busy=false;
function element(tag,value,cls){
  const node=document.createElement(tag);
  if(value)node.textContent=value;
  if(cls)node.className=cls;
  return node;
}
function row(title,value,description){
  const line=element('div',null,'row');
  const text=element('div');
  text.append(element('b',title));
  if(description)text.append(element('small',description));
  line.append(text,element('strong',value));
  el('content').append(line);
}
function card(){
  const panel=element('div',null,'card');
  const text=element('div');
  text.append(element('span','虚构店铺','badge'),element('h3','纸鹤文具店'),element('small','方格笔记本 · 蓝色钢笔'));
  const img=element('img');img.src='crane.svg';img.alt='';
  panel.append(text,img);
  el('content').append(panel);
}
function action(id,op,title){
  const b=el(id);
  b.hidden=!op;
  b.textContent=title||'';
  b.dataset.action=op||'';
}
function heading(title,hint,op,label){
  el('title').textContent=title;
  el('hint').textContent=hint;
  action('next',op,label);
}
function render(){
  const s=state;
  el('content').replaceChildren();
  el('end').hidden=!key;
  action('extra');
  document.querySelectorAll('li').forEach((step,i)=>{
    if(i+1===s.step)step.setAttribute('aria-current','step');
    else step.removeAttribute('aria-current');
    step.classList.toggle('done',i+1<s.step);
  });
  el('label').textContent='第 '+s.step+' 步 / 共 6 步';
  switch(s.step){
    case 1:
      if(key){
        heading('继续上次体验','核对上次操作的结果，避免重复提交。','state','重新读取进度');
        el('end').hidden=true;
        break;
      }
      heading('给纸鹤文具店接入防护','从验证店铺开始，亲自确认业务规则，再试一次下单和退货。','add','开始体验 →');
      card();break;
    case 2:
      heading('验证演练店铺的身份','系统会核对预设的店铺标识和接口。这里无需填写真实域名。','verify','验证店铺');
      row('店铺名称',s.name);row('店铺标识',s.id);
      break;
    case 3:
      heading('连接独立防护代理','启动专属的临时商城和防护代理。后续请求会经过代理，再由商城处理。','install','连接代理');
      row('店铺身份','已验证',s.name);
      row('业务数据','独立副本','只包含本次体验的虚构商品和账号');
      break;
    case 4:
      heading('检查店铺环境','代理已连接。再次核验店铺、账号和记录，全部通过后才能确认规则。','check','复核并继续');
      for(const c of s.checks)row(c.title,c.passed?'通过':'需检查',c.detail);
      break;
    case 5:
      if(!s.dna){
        heading('验证业务规则','在隔离副本里检查商品价格、库存、账号权限和收藏记录，结果由你确认。','observe','运行隔离验证');
        card();
      }else{
        const ok=s.dna.ok;
        heading(ok?'请确认以下规则':'有规则需要复核','已完成 '+s.dna.checks+' 项检查。批准只对本次临时店铺有效。',ok?'approve':'observe',ok?'批准本次演练规则':'重新验证');
        for(const r of s.dna.rules)row(r.title,r.passed?'通过':'未通过',r.detail);
      }
      break;
    case 6:
      if(!s.active){
        heading('开启演练防护','开启后，系统会发送一次不支持的 12 小时查询，检查代理能否拒绝并记录这次请求。','activate','开启并测试拦截');
        row('规则审批','已批准');row('生效范围','仅纸鹤文具店');
        break;
      }
      const t=s.trial;
      heading(!t?'已拦截无效查询':t.ok?'交易和退货已验证':'交易结果未确认',
        !t?'接下来模拟顾客收藏和下单，再由店主调价并处理退货。':t.ok?'店主调价后，原订单仍按下单时的价格结算。退货后库存已恢复。':'为避免重复下单，本轮不会重试。请结束体验后重新开始。',
        t?'finish':'trial',t?'结束本轮体验':'验证正常交易');
      row('累计拦截',s.events.blocked+' 次','最近一次拒绝了 12 小时查询 · HTTP '+s.events.status);
      if(t?.ok){
        row(t.product,'已退货','顾客已收藏，另一位顾客和访客看不到该订单与收藏。');
        row('订单金额 / 商品现价','¥'+t.paidCents/100+' / ¥'+t.currentCents/100);
        row('下单前 → 下单后 → 退货后',t.stock.join(' → '));
        row('交易期间',t.blockedAfter===t.blockedBefore?'未新增拦截':'请核对');
      }
      if(s.events.blocked<4)action('extra','probe','再测一次拦截');
  }
}
function clear(){
  key=null;sessionStorage.removeItem(storage);state={step:1,revision:0};
}
async function run(op){
  if(busy)return;
  if(op==='finish'){dialog.showModal();return}
  busy=true;
  const buttons=[el('end'),el('next'),el('extra')];
  for(const b of buttons)b.disabled=true;
  el('error').textContent='';
  el('next').textContent=op==='trial'?'正在下单、调价和退货…':'处理中…';
  try{
    const headers={'Content-Type':'application/json','X-Demo':'1'};
    if(key)headers['X-Demo-Session']=key;
    const r=await fetch('session',{method:'POST',headers,credentials:'omit',redirect:'error',
      body:JSON.stringify({action:op,revision:state.revision}),signal:AbortSignal.timeout(30000)});
    const data=await r.json();
    if(!r.ok){
      if([401,500].includes(r.status))clear();
      el('error').textContent=data.error;
    }else if(data.ended)clear();
    else{
      state=data.state;
      if(data.key){key=data.key;sessionStorage.setItem(storage,key)}
    }
  }catch{
    el('error').textContent='连接中断，请重新读取进度。';
    if(key)state={step:1,revision:0};
  }finally{
    busy=false;
    render();
    for(const b of buttons)b.disabled=false;
    if(el('error').textContent)el('error').scrollIntoView({block:'nearest'});
    else if(op!=='state')el('title').focus({preventScroll:true});
    if(!el('error').textContent&&el('title').getBoundingClientRect().top<0)el('title').scrollIntoView();
  }
}
for(const id of ['next','extra'])el(id).onclick=()=>run(el(id).dataset.action);
el('end').onclick=()=>dialog.showModal();
dialog.onclose=()=>{if(dialog.returnValue==='end')run('end');dialog.returnValue=''};
render();
if(key)run('state');
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
