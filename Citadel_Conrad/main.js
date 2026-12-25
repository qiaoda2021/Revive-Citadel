const $=id=>document.getElementById(id),cloud='https://revive-dualguard-v11.plaidhazel4096.chatgpt.site';
const base=document.body.hasAttribute('data-integrated')?'':cloud;
let zh=new URLSearchParams(location.search).get('lang')==='zh',stopHero;
const t=(en,cn)=>zh?cn:en;
const mark='<svg viewBox="0 0 40 44" fill="none" aria-hidden="true"><path d="M4 4v19q0 9 16 17 16-8 16-17V4l-9 5V3l-7 4-7-4v6z" stroke="#74f1e2" stroke-width="3" stroke-linejoin="round"/><path d="M12 16v7l8 7 8-7v-7l-8 6z" fill="#74f1e2"/></svg>';
const globe='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12H22"/></svg>';
const play='<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none"><circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4z" fill="currentColor"/></svg>';
function render(){
 stopHero?.();document.documentElement.lang=zh?'zh':'en';document.title=t('Citadel — Security that remembers','Citadel 坚城 · 记得业务规则的网站安全系统');
 const logo=`<a class="logo" href="#top">${mark}Citadel</a>`;
 const tests=[
 [t('Customer records stay private','客户库只对管理员开放'),t('The Revive service rejected anonymous requests and ordinary accounts. The designated administrator could read the masked directory.','Revive 服务拒绝了匿名及普通账号的请求。指定管理员可以读取脱敏客户库。')],
 [t('Price changes preserve past orders','改价不改历史订单'),t('Changing a catalog price updated the member view without changing the amount on the original order.','商品定价变更后，会员看到新价格，原订单金额不变。')],
 [t('Favorites stay with their owner','收藏按账号隔离'),t('A saved item appeared for its owner, not for the second test account.','一个账号保存商品后能看到自己的收藏，另一个测试账号看不到。')],
 [t('What remains to be tested','还需要验证什么'),t('These are isolated checks on the Revive service with synthetic data. Automatic code repair, live traffic interception on client sites and production rollback are design goals. We have not measured them in customer deployments.','以上结果来自 Revive 服务代码与合成数据的隔离测试。自动修复代码、在客户站点实时拦截和生产版本回滚仍是设计目标，尚未在真实客户部署中测量。')]
 ];
 $('app').innerHTML=`<header><div class="wrap row navbar">${logo}<nav class="navlinks"><a href="#cycle">${t('How it works','运行机制')}</a><a href="#lab">SiteDNA Lab</a><a href="#evidence">${t('Evidence','验证依据')}</a></nav><div class="actions headActions"><button id="lang" class="lang">${globe}${t('中文','EN')}</button><a class="btn mini" href="${base}/revive">${t('Revive demo','Revive 演示')}</a></div></div></header>
<main><div class="hero"><div class="sky"></div><div class="wrap">
<div class="pitch"><div class="ey">${t('Business-aware web security','懂业务的网站安全系统')}</div>
<h1>${t('Every website<br>has its own <em>DNA.</em>','每个网站都有<br>自己的<em>安全基因。</em>')}</h1>
<p>${t('Our security prototype remembers how your store should work. Try a fix on a copy before it can disrupt a single order.','Citadel 原型记住网店的业务规则。先在独立副本里验证修复方案，再决定能否上线。')}</p>
<div class="actions"><a class="btn hot" href="#lab">${t('Try SiteDNA','体验 SiteDNA')}</a><a class="btn" id="tour" href="#cycle">${play}${t('Play the cycle','播放工作流程')}</a></div>
</div>
<canvas id="dna" tabindex="0" aria-label="${t('Drag or use arrow keys to rotate SiteDNA','拖动或使用方向键旋转 SiteDNA')}"></canvas>
<div class="dnaControl"><span class="hint">${t('Drag to rotate','拖动旋转')}</span><button id="split" class="btn mini"></button><button id="pause" class="round"></button></div>
</div></div>
<section class="chapter" id="cycle"><div class="wrap">
<div class="intro"><div><div class="ey">${t('The protection cycle','持续防护机制')}</div><h2>${t('Keep the store open.','让网店照常营业。')}</h2></div><p class="lede">${t('A small team can launch a store in a weekend. Maintaining it is harder. Follow a proposed repair from the first signal to a safe release.','小团队一个周末就能搭好网店，长期安全维护却更难。点选下方模块，看一项修复如何从发现异常走到受控上线。')}</p></div>
<div class="row toolbar"><div class="tabs"><button id="sys">${t('System view','系统剖面')}</button><button id="flow">${t('Flowchart','流程图')}</button></div><button class="btn mini" id="play"></button></div>
<div class="stage"><div class="board"><div id="board"></div><button class="zoom btn mini" id="zoom">${t('Enlarge diagram','放大视图')}</button></div><div class="copy" id="explain"></div></div>
</div></section>
<section class="chapter" id="lab"><div class="wrap">
<div class="ey">SiteDNA Lab</div><h2>${t('Would you ship this fix?','这项修复可以发布吗？')}</h2>
<p class="lede">${t('Pick a rule for Revive, our sample store. Test a change, approve it or roll it back. Then try the next version to see what SiteDNA remembers.','为模拟网店 Revive 选择规则，验证变更，再决定保存或回滚。进入下一版本，看看 SiteDNA 记住了什么。')}</p>
<div class="shop"><div class="labbox" id="labbox"></div><div class="review" id="review" aria-live="polite"></div></div>
<div id="trail"></div><div class="row footbar"><span id="memory"></span><div class="actions"><button class="under" id="export">${t('Export evidence','导出验证记录')}</button><button id="reset">${t('Reset lab','重置实验')}</button></div></div>
</div></section>
<section id="evidence" class="chapter"><div class="wrap evidence"><div><div class="ey">${t('Prototype evidence','原型验证')}</div><h2>${t('What we tested.','我们验证了什么。')}</h2>
<p class="lede">${t('Revive is our working test store. We ran its backend locally with fictional records and separate test accounts. The lab above illustrates our proposed release process.','Revive 是可运行的测试商城。我们用虚构记录和不同测试账号在本地运行了商城后端。上方实验展示拟议的发布流程。')}</p>
<div class="actions"><a class="btn hot" href="${base}/user">${t('Visit store · sign in','进入商城 · 需登录')}</a><a class="btn" href="${base}/revive">${t('Protection demo','防护演示')}</a></div>
</div><div class="list">${tests.map(([title,desc],i)=>`<details ${i===0?'open':''}><summary>${title}</summary><p>${desc}</p></details>`).join('')}</div></div></section>
</main>
<footer><div class="wrap row">${logo}<small>Conrad Challenge · Cyber-Technology and Security</small><div class="actions"><a href="${base}/admin">${t('Admin sign-in','管理员登录')}</a><a href="#top">${t('Back to top','回顶部')}</a></div></div></footer>`;
 $('lang').onclick=()=>{const u=new URL(location.href);zh=!zh;u.searchParams.set('lang',zh?'zh':'en');try{history.replaceState(null,'',u)}catch{}render()};
 system();lab();stopHero=helix($('dna'));
 $('tour').onclick=()=>{selectStep(0);$('play').click()};
}
if(['#customers','#defense','#content','#en'].includes(location.hash))location.replace(base+'/revive'+location.hash);
else{render();if(['#lab','#cycle','#evidence'].includes(location.hash))requestAnimationFrame(()=>document.querySelector(location.hash)?.scrollIntoView({behavior:'instant'}))}

