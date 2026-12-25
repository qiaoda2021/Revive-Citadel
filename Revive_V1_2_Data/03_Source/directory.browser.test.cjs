const {chromium}=require('playwright'),a=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1380,height:960},offline:true});
  const err=[];p.on('pageerror',e=>err.push(e.message));p.on('request',r=>{if(!r.url().startsWith('file:'))err.push('unexpected network')});
  const shot=name=>p.screenshot({path:path.join(__dirname,'../04_Verification/'+name+'.png'),fullPage:true});
  p.setDefaultTimeout(3000);
  const dir=pathToFileURL(path.join(__dirname,'../01_Prototype/Revive.html')).href;
  const click=k=>p.locator('[data-act="cust-'+k+'"]').first().click();
  const see=async(k,v)=>a.ok((await p.locator(k).first().innerText()).includes(v),v);
  await p.goto(dir+'#customers');a.deepEqual(err,[]);await see('.cx-profile','U1001');await shot('customers');
  await click('next');await see('.cx-profile','U1009');await click('prev');
  await p.fill('#cx-query','R601074');a.equal(await p.locator('button.cx-row').count(),1);await see('.cx-profile','U1001');
  await p.fill('#cx-query','S030');await see('.cx-profile','S030');await p.fill('#cx-query','xyz');await see('.empty','没有');
  await click('reset');await p.selectOption('#cx-filter','claims');await see('.cx-list .cardfoot','24');
  await p.selectOption('#cx-filter','open');await see('.cx-list .cardfoot','7 ');
  await click('reset');await p.locator('button.cx-row').nth(1).click();await see('.cx-profile','U1002');
  for(const locale of ['zh','en']){
   if(locale==='en')await p.click('[data-act="lang"]');
   for(const width of [320,390,768,1024,1366,1440]){
    await p.setViewportSize({width,height:900});a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),locale+width);
    if(width===390&&locale==='zh')await shot('customers-mobile');
   }
  }
  await click('load');a.equal(await p.locator('.ticket').count(),30);await p.check('#dedupe');await p.check('#consent');await see('main','24');
  await p.locator('nav [data-v="3"]').click();await see('.gmodel','12');await see('.gmodel','6');a.deepEqual(err,[]);
  console.log('PASS directory, filters & search, bilingual layout, matching, projected counts');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
