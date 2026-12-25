const {chromium}=require('playwright'),fs=require('node:fs'),a=require('node:assert/strict'),crypto=require('node:crypto');
const ip='https://39.109.58.35',url=ip+'/revive',live=process.argv.includes('--live'),bytes=fs.readFileSync('revive.html'),csp=fs.readFileSync('https.conf','utf8').match(/add_header Content-Security-Policy "(.+?)" always/)[1];
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true});try{
 const p=await b.newPage({viewport:{width:1366,height:880},permissions:['clipboard-read','clipboard-write']});
 p.setDefaultTimeout(4000);p.setDefaultNavigationTimeout(18000);
 const errors=[],requests=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,180))});
 p.on('request',r=>requests.push(r.url()));
 if(!live)await p.route('**/*',r=>r.request().url().split('#')[0]===url?r.fulfill({body:bytes,contentType:'text/html; charset=UTF-8',headers:{'Content-Security-Policy':csp}}):r.abort());
 const res=await p.goto(url);a.equal(res.status(),200);a.equal(res.headers()['content-security-policy'],csp);a.equal(sha(await res.body()),sha(bytes));console.log(live?'PUBLIC HTTPS 200':'Local release + Nginx CSP',sha(bytes));
 const q=s=>p.locator(s),click=(key,v)=>p.click('[data-act="ez-'+key+'"]'+(v!=null?'[data-v="'+v+'"]':'')),get=s=>p.innerText(s),check=async pattern=>{await click('check');a.match(await get('#ez-verdict'),pattern)},empty=async()=>a.equal(await q('#ez-verdict').count(),0);
 const esc=async()=>{await p.keyboard.press('Escape');await p.waitForSelector('dialog[open]',{state:'hidden'})};
 const noScroll=async()=>a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal scroll: '+JSON.stringify(p.viewportSize()));
 const shot=async(name)=>{if(!live)return;await p.mouse.move(0,0);await p.waitForTimeout(230);await p.screenshot({path:'live-'+name+'.png',fullPage:true})};
 a.match(await get('h1'),/交给 AI/);a.doesNotMatch(await get('body'),/9 条|服务器策略|事件分布/);await shot('home');
 await click('help');a.match(await get('#modal'),/虚构/);await esc();
 await click('recent');a.match(await get('#modal'),/还没有/);await esc();
 await check(/先别/);await click('correct');a.match(await get('#ez-verdict'),/没发现/);await click('edit');a.doesNotMatch(await p.inputValue('#ez-text'),/联系方式/);
 await click('sample','memory');await check(/先别/);a.match(await get('main'),/授权|权限/);
 await click('edit');await empty();await click('sample','contact');await check(/隐藏/);a.doesNotMatch(await get('#ez-masked'),/@/);a.match(await get('#ez-masked'),/联系方式 1/);
 await click('copy');await p.waitForFunction(()=>document.querySelector('#ez-copy-msg').innerText.length>0);
 a.equal(await p.evaluate(()=>navigator.clipboard.readText()),await get('#ez-masked'));
 await click('next');await empty();await click('check');a.match(await get('#ez-error'),/先/);
 const fill=async s=>q('#ez-text').fill(s);
 await fill('https://example.invalid/test');await click('check');a.match(await get('#ez-error'),/网址/);
 await fill('x'.repeat(16385));await click('check');a.match(await get('#ez-error'),/太长/);
 await fill('hello@example.com  hello@example.com 138 0000 0000');await check(/隐藏/);
 a.equal((await get('#ez-masked')).match(/联系方式 1/g).length,2);a.match(await get('#ez-masked'),/联系方式 2/);a.doesNotMatch(await get('#ez-masked'),/hello|138/);
 await click('edit');await fill('虚构订单MARKER-6132 <div>文字</div>');await p.keyboard.press('Control+Enter');a.match(await get('#ez-verdict'),/没发现/);
 await q('summary').first().click();a.match(await get('.ez-original'),/<div>/);a.equal(await q('.ez-original div').count(),0);
 await click('recent');a.doesNotMatch(await get('#modal'),/MARKER|example\.com/);a.equal(await q('.ez-history details').count(),6);
 p.once('dialog',d=>d.accept());await click('clear');a.match(await get('#modal'),/还没有/);await esc();
 console.log('PASS examples, correction, memory, masked clipboard, repeated contacts, blank/URL/length handling, keyboard, text escaping, history privacy and clearing');
 await click('next');await click('sample','normal');
 const load=(name,data)=>q('#ez-file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(data)});
 await load('example.pdf','badfile');await p.waitForSelector('#ez-error:not(:empty)');a.doesNotMatch(await p.inputValue('#ez-text'),/badfile/);
 await load('sample.txt','收到的鞋子太大了。');await p.waitForFunction(()=>document.getElementById('ez-text').value.includes('鞋子'));
 await check(/没发现/);await click('edit');await click('tab',9);
 await check(/店外/);await click('correct');a.match(await get('#ez-verdict'),/符合/);await click('edit');await click('detail','personal');await check(/去掉/);
 await click('edit');await click('target','outside');await check(/店外/);a.match(await get('main'),/姓名/);
 await click('home');await empty();a.match(await p.inputValue('#ez-text'),/鞋子/);
 await click('wipe');await load('test.csv','name,email\nA,first@example.com\nB,next@example.com');await p.waitForFunction(()=>document.getElementById('ez-text').value.includes('first@'));await check(/隐藏/);a.equal((await q('#ez-masked').textContent()).split('\n').length,3);a.doesNotMatch(await get('#ez-masked'),/@/);
 await click('next');await fill('mail: abc&#64;example.com');await check(/隐藏/);a.doesNotMatch(await get('#ez-masked'),/abc/);await click('next');
 console.log('PASS CSV line breaks, normalized contact masking');
 console.log('PASS file validation, all four destination/report combinations, correction and draft recovery');
 const open=async i=>{await click('tools');await click('open',i);await p.waitForSelector('main.container h1')};
 for(const i of [3,6,0,1,4,5]){
   await open(i);console.log('tool',i,await get('h1'));
   if(i===6){
    await p.click('[data-act="def-pane"][data-v="content"]');await p.click('[data-act="def-inspect"]');a.match(await get('#def-result'),/拒绝写入授权/);
    await p.selectOption('#def-recipient','outside');await p.click('[data-act="def-inspect"]');a.match(await get('#def-result'),/接收方未获准/);
    await p.click('[data-act="def-pane"][data-v="audit"]');a.doesNotMatch(await get('main'),/MARKER-6132/);
   }
   if(i===1){await p.click('[data-act=suite]');await p.waitForSelector('.suite');a.match(await get('.suite'),/120|30/)}
   await p.click('.ez-back');await p.waitForSelector('#ez-text');
 }
 a.deepEqual(requests,[url]);a.deepEqual(errors,[]);
 await p.click('.login-open');a.equal(await q('.role-choice').count(),2);
 for(const x of await q('.role-choice').evaluateAll(els=>els.map(e=>e.href)))a.ok(x.startsWith('https://revive-dualguard-v11.plaidhazel4096.chatgpt.site/signin-with-chatgpt?'));
 await esc();console.log('PASS all tools, advanced content check and audit, 120 simulations, sign-in links only; no data requests');
 await p.reload();await click('recent');a.match(await get('#modal'),/还没有/);await esc();
 for(const width of [320,360,390,430,768,1024]){
   await p.setViewportSize({width,height:810});await noScroll();
   if(width===390)await shot('phone');
   await check(/先别/);await noScroll();if(width===390)await shot('result');
   await click('tab',9);await noScroll();await click('tab',8);await p.click('[data-act=lang]');a.equal(await p.getAttribute('html','lang'),'en');await noScroll();
   await check(/AI/);await noScroll();await click('edit');await click('sample','contact');await check(/Hide/);await noScroll();await click('edit');await click('sample','ask');await p.click('[data-act=lang]');
 }
 console.log('PASS CN/EN, responsive 320/360/390/430/768/1024, refresh clears history');
 for(const hash of ['#content','#defense','#en']){
  await p.goto(url+hash);await p.reload();
  await p.waitForSelector(hash==='#content'?'#def-text':hash==='#en'?'html[lang=en] #ez-text':'.d-lab');
 }
 a.equal(await q('.ez-links a').last().getAttribute('href'),'/#lab');
 if(live){
  const nav=p.waitForResponse(ip+'/');await p.click('.ez-links a:last-child');const r=await nav;a.equal(r.status(),200);a.ok((await r.body()).equals(fs.readFileSync('../bundle/index.html')));await p.waitForSelector('#lab');
  a.equal(p.url(),ip+'/#lab');
 }
 a.deepEqual(errors,[]);console.log('PASS deep links, no page or console errors, existing Citadel /#lab link');
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
