const {chromium}=require('playwright'),fs=require('fs'),{pathToFileURL}=require('url');
(async()=>{const b=await chromium.launch({channel:'msedge',headless:true});try{
const p=await b.newPage({viewport:{width:1366,height:880}});
p.setDefaultTimeout(2600);p.on('pageerror',e=>console.log('page error:',e.message));p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,100))});
await p.goto(pathToFileURL(require('path').resolve('revive.html')).href);
const shot=async name=>{await p.waitForTimeout(260);await p.screenshot({path:name+'.png',fullPage:true})}
await shot('home');await p.setViewportSize({width:390,height:810});await shot('phone');
const btn=(name)=>p.locator('[data-act="ez-'+name+'"]').first().click();
await btn('check');await shot('phone-result');await btn('correct');await shot('ok');
await p.setViewportSize({width:1366,height:840});await btn('tab');await p.locator('[data-v="9"]').first().click();await shot('send');await btn('check');await shot('send-result');await btn('tools');await shot('tools');await btn('open');await shot('advanced');
}finally{await b.close()}})()
