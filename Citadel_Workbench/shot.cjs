const {chromium}=require('playwright'),{pathToFileURL}=require('url');
const {join}=require('node:path');
const preview=join(__dirname,'preview');
const proof=join(preview,'proof');
require('node:fs').mkdirSync(proof,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'msedge'});try{const p=await b.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(2400);
p.on('pageerror',e=>console.log(e.stack));p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(-280))});
await p.route(/^https?:/i,route=>route.abort());
await p.goto(pathToFileURL(join(preview,'revive.html')).href);
const shot=async n=>{await p.mouse.move(0,0);const fullPage=!(await p.locator('dialog[open]').count());await p.screenshot({path:join(proof,n+'.png'),fullPage,animations:'disabled'})};
const nav=async i=>p.click('.wb-side [data-act=wb-nav][data-v="'+i+'"]');
await shot('home');await p.click('.wb-task [data-act=wb-show]');await shot('drawer');await p.keyboard.press('Escape');await nav(12);await shot('traffic');await nav(8);await shot('easy');await nav(13);await shot('memory');await nav(10);
await p.setViewportSize({width:390,height:844});await shot('phone');await p.click('.wb-task [data-act=wb-show]');await shot('mobile-drawer');
await p.keyboard.press('Escape');await p.click('[data-act=lang]');await shot('phone-en');
await p.setViewportSize({width:320,height:680});await p.click('.wb-task [data-act=wb-show]');await p.click('[data-act=wb-approve]');await shot('approval-en');
}finally{await b.close()}})()
