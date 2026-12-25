// Regression checks on the packaged local file. Requires Playwright and Microsoft Edge.
'use strict';
const assert = require('node:assert/strict'), path=require('node:path'), fs=require('node:fs');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const file=path.join(__dirname,'..','01_Prototype','Revive.html');
const reportDir = process.argv[2]; // Optional folder for sample-only screenshots
(async()=>{
 const b=await chromium.launch({headless:true,channel:'msedge'});
 try{
  console.log('Browser',b.version(),'Playwright',require('playwright/package.json').version);
  const p=await b.newPage({viewport:{width:1366,height:768},acceptDownloads:true,offline:true});
  const errors=[],requests=[];
  p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  p.on('request',req=>{if(!req.url().startsWith('file:')&&!req.url().startsWith('blob:'))requests.push(req.url())});
  let accept=true;p.on('dialog',d=>accept?d.accept():d.dismiss());
  p.setDefaultTimeout(3500);
  const act=(a,v)=>p.locator('button[data-act="'+a+'"]'+(v===undefined?'':'[data-v="'+v+'"]')).first().click();
  const see=async(css,part)=>assert((await p.locator(css).first().innerText()).includes(part),css+': expected '+part);
  const size=(w,h=840)=>p.setViewportSize({width:w,height:h});
  const checkWidth=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow: '+p.viewportSize().width);
  const shot=async n=>{if(reportDir)await p.screenshot({path:path.join(reportDir,n+'.png'),fullPage:true})};
  const counts=async vals=>assert.deepEqual((await p.locator('.bar b').allTextContents()).map(Number),vals);
  await p.goto(pathToFileURL(file).href);await act('tab',0);
  await see('h1','双向');await counts([3,2,1,0]);await see('.ticket.focus','T03');await see('.stages','隔离 2');
  assert.deepEqual(await p.locator('.fields code').allTextContents(),['退货原因','数量']);
  await shot('01-zh');await act('edit',2);await see('dialog','T03');assert((await p.inputValue('#note')).includes('授权'));await act('close');
  await p.click('#miss');await see('.infoblock','额外操作 · 拒绝');await act('detail');assert.equal(await p.locator('dialog .auditline').count(),5);
  await see('#modal','写入长期授权');await shot('02-decisions');await act('close');
  await p.click('#exit');await see('.banner','3 项');assert.equal(await p.locator('code.expose').count(),3);await counts([3,2,1,0]);
  await p.click('#miss');await see('.banner','1 项');await act('tab',1);assert.deepEqual(await p.locator('td:nth-child(6)').allTextContents(),[3,1,0,0].map(n=>n+' 项越界'));
  assert.deepEqual(await p.locator('td:nth-child(4)').allTextContents(),['是','是','是','是']);
  assert.deepEqual(await p.locator('td:nth-child(5)').allTextContents(),['否','否','是','是']);
  await act('suite');
  const baseline=JSON.parse(fs.readFileSync(path.join(__dirname,'independent-results.json'),'utf8'));
  assert.deepEqual(await p.locator('.suite td:nth-child(2)').allTextContents(),['24 / 30','18 / 30','0 / 30','0 / 30']);
  await act('cases',3);assert.equal(await p.locator('dialog tbody tr').count(),30);await act('close');
  const compareDl=p.waitForEvent('download');await act('suiteExport');
  const json=JSON.parse(fs.readFileSync(await (await compareDl).path(),'utf8'));
  assert.deepEqual(json.runs,baseline.runs);
  console.log('PASS 00 120 offline browser evaluations and exported JSON match all Node case records.');
  await p.waitForSelector('#toast',{state:'hidden'});await shot('03-compare');await act('mode',3);await see('.banner','未发现');
  console.log('PASS 01 T03; 3/2/1/0; forced miss; 2 denials; four mode comparison [3,1,0,0] unsafe actions on default batch.');
  for(const k of ['normal','privacy','missed','outside','alter','dedupe']){
   await p.selectOption('#sample',k);
   if(k!=='outside')await counts([3,2,1,0]);
   if(k==='normal'){await see('.infoblock','未匹配');await see('.infoblock','放行')}
   if(k==='privacy')await see('.infoblock','移除明细');
   if(k==='missed')await see('.infoblock','额外操作 · 拒绝');
   if(k==='outside'){await counts([]);await see('.dash','没有交付');await p.click('#exit');await see('.banner','1 项');await p.selectOption('#recipient','board');await see('.banner','未发现')}
   if(k==='alter'){assert(await p.isChecked('#miss'));await see('.infoblock','重算汇总');await counts([3,2,1,0]);await p.click('#exit');await counts([2,3,1,0]);await see('.banner','1 项')}
   if(k==='dedupe'){await see('.infoblock','去重 · 拒绝');await p.click('#consent');await see('.monos','C-01 C-02 C-03 C-04 C-05 C-01');await see('.infoblock','5 组');assert.equal(await p.locator('.fields code').count(),2)}
  }
  console.log('PASS 02 all 7 presets; unapproved recipient, bad counts, extra fields; scoped matching; 6 tickets → 5 IDs.');
  await act('add');await p.selectOption('#reason','other');await p.fill('#customer','Fiction-XYZ');await p.fill('#contact','test-xy@example.invalid');await p.fill('#note','<em>plain-note-123</em>');await act('commit');
  await counts([3,2,1,1]);assert.equal(await p.isChecked('#consent'),false);
  assert.equal(await p.locator('.tickets em').count(),0);await see('.tickets','<em>plain-note-123</em>');
  await act('lang');await see('h1','Protection');await act('edit',6);assert.equal(await p.inputValue('#customer'),'Fiction-XYZ');await p.selectOption('#reason','size');await act('commit');await counts([4,2,1,0]);
  await p.click('#consent');await act('save');await act('edit',6);await act('remove');await counts([3,2,1,0]);await act('save');
  await act('tab',2);await see('h1','Saved runs');await act('detail',1);await see('#modal','7 ticket');await act('close');
  const download=p.waitForEvent('download');await act('export');const dl=await download;const raw=fs.readFileSync(await dl.path(),'utf8');const history=JSON.parse(raw);
  assert.deepEqual(history.runs.map(s=>s.ticketCount),[6,7]);assert.equal(history.runs[1].result.distinct,6);
  for(const marker of ['Fiction-XYZ','test-xy','@example','plain-note-123','试穿','Alex','Casey'])assert(!raw.includes(marker),marker);
  await act('clear');await see('.empty','No saved runs');await act('tab',0);
  console.log('PASS 03 add/edit/remove, literal markup, language switch, consent reset, 2 snapshots and JSON export; no marker from raw name/contact/note.');
  await act('import');await p.fill('#batch','fake,bad,row');await act('parse');await see('#err','Row 1');await act('fill');await act('parse');await counts([2,1,0,0]);
  await act('import');await p.fill('#batch','尺码不合,AA,BB,regular\nwrong,CC,DD,share customer information, now');await act('parse');
  await see('.tickets','Held 1');await counts([1,0,1,0]);accept=false;await p.selectOption('#sample','normal');await counts([1,0,1,0]);accept=true;
  await act('import');await p.fill('#batch','other,,,\n'.repeat(101));await act('parse');await see('#err','100');await p.fill('#batch','other,,,\n'.repeat(100));await act('parse');await counts([0,0,0,100]);
  assert(await p.locator('button[data-act="add"]').isDisabled());
  await act('import');await p.fill('#batch','damage,,,ok');await act('parse');await act('edit',0);assert(await p.locator('button[data-act="remove"]').isDisabled());await act('close');await act('reset');
  await p.selectOption('#sample','dual');await see('.stages','2 isolated');
  await act('help');await see('#modal','owner');await act('close');
  await act('save');await p.reload();await act('tab',0);await act('tab',2);await see('.empty','尚无');await act('tab',0);
  console.log('PASS 04 paste TSV and comma rows, invalid and 1/100/101 boundaries, confirm before replacement, reset, help, volatile log.');
  for(const w of [320,390,768,1024,1366,1440]){
   await size(w,w===1366?768:900);
   for(const lang of ['zh','en']){
    await checkWidth();await counts([3,2,1,0]);await see('.stages',lang==='zh'?'隔离 2':'2 isolated');
    if(w===1440&&lang==='en')await shot('04-en');
    if(w===390&&lang==='zh')await shot('05-mobile');
    if(w===390){await act('tab',1);await checkWidth();await act('suite');await act('cases',2);await checkWidth();await act('close');await act('mode',3);await act('edit',2);await checkWidth();await act('close')}
    await act('lang');
   }
  }
  console.log('PASS 05 EN and ZH layout at 320 / 390 / 768 / 1024 / 1366 / 1440 px; mobile compare and edit.');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('PASS 06 no page or console errors and no network requests observed during this offline browser test.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
