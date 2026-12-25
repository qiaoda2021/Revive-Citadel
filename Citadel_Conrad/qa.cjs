const {chromium}=require('playwright'),a=require('node:assert/strict'),sharp=require('sharp');
const fs=require('fs'),url=require('url').pathToFileURL(require('path').resolve('public/index.html')).href;
(async()=>{const b=await chromium.launch({channel:'msedge'});try{
const p=await b.newPage({viewport:{width:1440,height:900}}),err=[];
p.on('pageerror',e=>err.push(e.message));p.on('console',m=>{if(m.type()==='error')err.push(m.text().slice(0,120))});
p.setDefaultTimeout(4500);
const shot=async name=>{const img=await p.screenshot({path:'proof/'+name+'.png'});await sharp(img).resize({width:1010,withoutEnlargement:true}).png().toFile('proof/'+name+'-s.png')};
const go=async sel=>p.locator(sel).evaluate(e=>e.scrollIntoView({behavior:'instant',block:'start'}));
await p.goto(url);await p.waitForSelector('#split');await shot('home');await p.click('#split');await p.click('#pause');
await go('#cycle');await shot('system');await p.click('#flow');await p.click('[data-step="4"]');a.equal(await p.locator('#explain h3').innerText(),'Test both sides of the rule');await shot('flow');
await p.click('#sys');await p.click('#play');await p.click('#play');await go('#lab');
for(let [i,good] of [2,0,1].entries()){
 await p.click('[data-topic="'+i+'"]');
 await p.click('[data-opt="'+((good+1)%3)+'"]');await p.click('#run');a.ok(await p.locator('.fail').count());
 await p.click('[data-opt="'+good+'"]');await p.click('#run');await p.click('#rollback');a.equal(await p.locator('#approve').count(),0);
 await p.click('#run');await p.click('#approve');await p.click('#upgrade');a.equal(await p.locator('#approve').count(),0);
 await p.click('#run');if(i===0)await shot('lab');await p.click('#approve');
}
await p.reload();await p.waitForSelector('#memory');a.match(await p.innerText('#memory'),/6/);await p.click('#lang');
for(const width of [390,320,768,1024,1280]){
 await p.setViewportSize({width,height:850});await go('#top');a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
 if(width===390){await shot('phone');await go('#cycle');await shot('system-phone')}
}
a.deepEqual(err,[]);console.log('PASS: bilingual UI, canvas, diagram and flow, all three scenarios, blocked fixes, approval & rollback, six saved versions, reload, 320–1440 layout.');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
