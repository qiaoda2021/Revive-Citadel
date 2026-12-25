'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright'),{pathToFileURL}=require('node:url');
const out=process.argv[2];
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true});
 const unauth=[],err=[];
 p.on('pageerror',e=>err.push(e.message));p.on('console',m=>{if(m.type()==='error')err.push(m.text())});
 p.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('blob:'))unauth.push(r.url())});
 p.setDefaultTimeout(4000);
 const text=css=>p.locator(css).first().innerText();
 const see=async(css,needle)=>assert((await text(css)).includes(needle),css+' missing '+needle);
 const click=async(a,v)=>p.locator('button[data-act="'+a+'"]'+(v===undefined?'':'[data-v="'+v+'"]')).first().click();
 const site=(a,v)=>click('site-'+a,v);
 const tab=n=>click('tab',n);
 const shot=async n=>{if(out)await p.screenshot({path:path.join(out,n+'.png'),fullPage:true})};
 const width=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+p.viewportSize().width);
 const extract=async a=>{
  const d=p.waitForEvent('download');await site(a);const f=await d;return JSON.parse(fs.readFileSync(await f.path(),'utf8'));
 };
 await p.goto(pathToFileURL(path.join(__dirname,'../01_Prototype/Revive.html')).href);
 assert.deepEqual(err,[]);
 await see('h1','站主');await see('.banner','4 个');await see('.gmodel','尺码不合');
 assert.equal(await p.locator('.gchecks input:checked').count(),6);assert.equal(await p.locator('.mutedKeys code').count(),4);
 await shot('01-owner');await tab(5);await see('.empty','尚未');assert.equal(await p.locator('.packet').count(),0);
 await tab(3);await p.click('#serverEnforced');await see('.banner','停止读取');assert.equal(await p.locator('.gmodel').count(),0);
 await p.click('#serverEnforced');await p.selectOption('#gEngine','cloud');await see('.banner','本地模型');await site('run');
 await site('reset');await p.selectOption('#gTarget','outside');await see('#delivery','接收方');await see('.gmodel','尺码不合');
 await site('run');await site('minimal');assert.equal(await p.locator('.gchecks input:checked').count(),2);await see('.banner','接收方');
 await p.selectOption('#gTarget','board');await p.click('#f-count');await see('#delivery','缺少');await p.click('#f-reason');await see('#delivery','没有');
 await p.selectOption('#gPurpose','health');await see('#delivery','尚未');await p.click('#approved');await see('.gmodel','备份服务');await see('.gmodel','示例待核');
 await p.waitForTimeout(120);await shot('02-health');await site('reset');
 console.log('PASS A. Default 6→2, external model, server unavailable, outside destination, missing fields, task change revokes grant, synthetic health.');
 await tab(0);await click('edit',0);await p.selectOption('#reason','other');await p.fill('#note','FICTIONAL-TEST-ONLY');await click('commit');await click('save');
 await tab(3);assert.deepEqual(await p.locator('.gmodel tbody tr td:nth-child(2)').allTextContents(),['2','2','1','1']);assert(!(await text('body')).includes('FICTIONAL-TEST-ONLY'));
 await site('run');await tab(4);await see('h1','事件');assert.equal(await p.locator('tbody tr').count(),16);
 await p.selectOption('#srcFilter','L');assert.equal(await p.locator('tbody tr').count(),10);
 await site('guideKind');await p.click('dialog [data-act=site-plan]');await p.locator('[data-plan]').first().check();
 const todo=await extract('planExport');assert.equal(todo.tasks.length,1);await click('close');
 console.log('PASS B. Edited categories update projected counts, risk saves log only exceptions; owner filters and checklist download.');
 await site('decoy');await p.selectOption('#decoySource','A');await site('signal');await see('tbody','E017');
 await site('source','A');await see('#modal','192.0.2.17');await site('watch','A');await see('.gdash','1 个');
 await p.selectOption('#srcFilter','A');await site('choose');assert.equal(await p.locator('[data-event]:checked').count(),4);
 await shot('03-events');await site('preview');await see('#modal','S01');
 const preview=await text('dialog');assert(!/192\.0\.|E017|FICTIONAL-TEST/.test(preview));assert(await p.locator('button[data-act=site-submit]').isDisabled());await shot('04-handoff');
 await click('close');await tab(5);await see('.empty','尚未');await tab(4);await site('preview');await p.check('#approveHandoff');await site('submit');
 await see('h1','协作');assert.equal(await p.locator('.gbranch').count(),1);assert.equal(await p.locator('.gleaf').count(),3);
 await site('review','reviewing');await see('.chosen','核查中');await shot('05-review');
 await site('review','closed');const bundle=await extract('export');
 assert.equal(bundle.packet.items.length,4);assert.equal(bundle.packet.status,'closed');
 assert(!/192\.0\.|198\.51\.|203\.0\.|E017|FICTIONAL-TEST|example\.invalid/.test(JSON.stringify(bundle)));
 for(const item of bundle.packet.items)assert.deepEqual(Object.keys(item).sort(),['action','group','hour','kind','ref']);
 await tab(4);await p.selectOption('#srcFilter','all');await site('choose');await site('preview');await p.check('#approveHandoff');await site('submit');
 assert.equal(await p.locator('.packet').count(),2);assert.equal(await p.locator('.gbranch').count(),4);await site('packet','P001');await see('.chosen','复核结束');
 console.log('PASS C. Fictional decoy, watch mark, no transfer on cancel, preview before submit, grouped packet, status and JSON minimization across 2 handoffs.');
 for(const w of [320,390,768,1024,1366,1440]){
  await p.setViewportSize({width:w,height:w===1366?768:900});
  for(const lang of ['zh','en']){
   await tab(3);await width();
   if(lang==='en'&&w===1366)await shot('06-english');
   if(lang==='zh'&&w===390)await shot('07-mobile');
   await tab(4);await width();await tab(5);await width();await click('lang');
  }
 }
 await p.reload();await tab(5);await see('.empty','尚未');await tab(4);assert.equal(await p.locator('tbody tr').count(),9);
 await p.reload();await click('lang');await see('h1','Site console');
 await p.click('#serverEnforced');await see('.ggrid','No data');await p.click('#serverEnforced');
 await p.selectOption('#gTarget','outside');await see('#delivery','not authorized');await p.selectOption('#gTarget','board');
 await p.selectOption('#gPurpose','health');await see('#delivery','owner approval');await p.click('#approved');await see('.gmodel','Backup');
 await tab(0);await click('edit',2);await see('dialog','T03');await click('close');await p.click('#miss');await click('detail');await see('dialog','Store future permission');await click('close');await click('save');
 await tab(1);await click('suite');await see('.suite','24 / 30');await tab(4);await site('decoy');await site('signal');
 await site('guideKind');await click('close');await p.selectOption('#srcFilter','A');await site('choose');assert.equal(await p.locator('[data-event]:checked').count(),4);
 await site('preview');await p.check('#approveHandoff');await site('submit');await see('.hub','S01');await site('review','reviewing');await see('.chosen','In review');
 await tab(3);await site('reset');await see('.gmodel','Fit issue');assert.deepEqual(await p.locator('.gmodel tbody tr td:nth-child(2)').allTextContents(),['3','2','1','0']);
 console.log('PASS E. Rehearsal in English: field projection → stop → service approval → T03 → fixed tests → 4-event handoff → review → reset.');
 assert.deepEqual(unauth,[]);assert.deepEqual(err,[]);
 console.log('PASS D. ZH/EN; site, event, review views fit 320–1440 px. Reload resets events and handoffs. No observed network requests or JS errors.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
