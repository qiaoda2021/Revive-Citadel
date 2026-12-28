const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {mkdirSync}=require('node:fs');
const {join}=require('node:path');

test('Edge · 店主和顾客，动态总览、下单退货、规则审批、检查、报表与手机导航',async t=>{
 const {workspace}=await import('./server.mjs');
 const {server,auth}=workspace({interval:0});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port+'/revive';
 const browser=await chromium.launch({channel:'msedge'});
 const errors=[];
 t.after(async()=>{await browser.close();server.close();assert.deepEqual(errors,[])});
 async function create(width){
   const p=await browser.newPage({viewport:{width,height:900}});
   p.on('pageerror',e=>errors.push(e.message));
   p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('favicon.ico'))errors.push(m.text())});
   p.setDefaultTimeout(4200);await p.goto(base);return p;
 }
 const nav=async(p,path)=>{await p.evaluate(path=>location.hash=path,path);await p.waitForFunction(path=>document.querySelector('aside a.selected')?.hash==='#'+path,path)};
 const btn=(p,name)=>p.getByRole('button',{name,exact:true}).first().click();
 const fill=(p,key,value)=>p.locator('[name="'+key+'"]').fill(value);
 const proof=join(__dirname,'proof');
 mkdirSync(proof,{recursive:true});
 const shot=async(p,file,fullPage=true)=>{
   await p.mouse.move(1,1);
   await p.screenshot({path:join(proof,file+'.png'),fullPage,animations:'disabled'});
 };
 const fit=async(p)=>{
   assert.deepEqual(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('main,.card,dialog[open],.bar,.row,footer')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className||n.tagName)),[],p.url());
 };
 const a=await create(1440);
 await a.emulateMedia({colorScheme:'light'});
 await a.waitForSelector('#setup');
 await shot(a,'setup');
 await fill(a,'key',auth.setupKey);
 await fill(a,'name','店主');await fill(a,'password','owner-password-test-only');
 await btn(a,'设置店主账号');await a.waitForSelector('.stats');
 await nav(a,'shop');await btn(a,'＋ 新增商品');
 const sale=a.getByRole('switch',{name:'上架销售'});
 assert.equal(await sale.isChecked(),true);
 await sale.press('Space');assert.equal(await sale.isChecked(),false);
 await sale.press('Space');assert.equal(await sale.isChecked(),true);
 await fill(a,'name','手工帆布包');await fill(a,'price','168.90');await fill(a,'stock','2');
 await btn(a,'保存商品');await a.getByText('手工帆布包',{exact:true}).waitFor();
 const b=await create(360);
 await b.locator('[href="#register"]').click();
 await b.waitForSelector('#register');
 await fill(b,'name','小乔');await fill(b,'password','member-password-test-only');
 await btn(b,'注册顾客账号');await btn(b,'收藏');await b.getByText('取消收藏').waitFor();
 await fit(b);await btn(b,'下单');await btn(b,'确认');await b.waitForSelector('dialog',{state:'hidden'});
 await btn(b,'菜单');await b.click('dialog a[href="#orders"]');
 await btn(b,'查看订单');await fill(b,'reason','尺寸不合适');await btn(b,'申请退货');
 await b.waitForSelector('dialog',{state:'hidden'});await b.locator('.row .requested').waitFor();
 await nav(a,'orders');await btn(a,'批量检查退货单');await a.getByText('1 笔已检查，0 笔建议复核').waitFor();await btn(a,'关闭');
 await btn(a,'查看订单');await btn(a,'同意退货');await btn(a,'确认');
 await a.locator('.row .returned').waitFor();
 await nav(a,'home');await fit(a);await shot(a,'home');
 await a.emulateMedia({colorScheme:'dark'});await fit(a);await shot(a,'home-dark');
 await a.emulateMedia({colorScheme:'light'});
 await btn(a,'查看规则');await btn(a,'在副本中验证');
 await a.waitForSelector('dialog .test');await shot(a,'approval',false);
 await btn(a,'批准启用');await btn(a,'确认');await a.waitForSelector('dialog',{state:'hidden'});
 await nav(a,'memory');await btn(a,'撤回上一版');await btn(a,'确认');await a.waitForSelector('dialog',{state:'hidden'});
 await nav(a,'check');await fill(a,'text','联系 example@example.com');await btn(a,'开始检查');
 await a.waitForSelector('#result textarea');assert.doesNotMatch(await a.inputValue('#result textarea'),/@/);
 await nav(a,'send');await a.check('[value="email"]');await btn(a,'开始检查');await a.waitForSelector('#result .block');
 await nav(a,'traffic');await btn(a,'6 小时');await a.waitForFunction(()=>document.querySelectorAll('.chart g').length===6);
 const trend=a.getByRole('slider',{name:'按小时查看请求'});
 await trend.focus();
 for(const [key,hour] of [['Home',1],['ArrowLeft',1],['ArrowRight',2],['End',6],['ArrowDown',5]]){
   await trend.press(key);
   assert.equal(await trend.getAttribute('aria-valuenow'),String(hour));
   assert.equal(await a.locator('.chart g').nth(hour-1).getAttribute('class'),'current');
   assert.match(await trend.getAttribute('aria-valuetext'),/请求 \d+ 次，拒绝 \d+ 次/);
 }
 await trend.click({position:{x:7,y:50}});
 assert.equal(await trend.getAttribute('aria-valuenow'),'1');
 await nav(a,'history');const [download]=await Promise.all([a.waitForEvent('download'),a.getByText('导出报告').click()]);
 assert.match(download.suggestedFilename(),/json$/);
 for(const w of [320,390,768,1024]){
   await a.setViewportSize({width:w,height:844});
   for(const path of ['home','risks','memory','traffic','orders','shop','customers','check','send','history']){
     await nav(a,path);await fit(a);
     if(path==='home'&&w===390)await shot(a,'phone',false);
     if(path==='risks'&&w===320){await btn(a,'查看详情');await fit(a);await btn(a,'关闭')}
   }
 }
 await btn(a,'退出');await a.waitForSelector('#login');
 await a.setViewportSize({width:1440,height:900});await shot(a,'login');
});
