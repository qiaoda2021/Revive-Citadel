const {chromium}=require('playwright'),fs=require('fs'),a=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await b.newPage({viewport:{width:1366,height:880}});
 const url='https://39.109.58.35/revive';
 const res=await p.goto(url,{timeout:25000});
 a.equal(res.status(),200);a.ok((await res.body()).equals(fs.readFileSync('../bundle/revive.html')));
 await p.screenshot({path:'before.png'});
 console.log('before: HTTPS 200, release matched',await p.locator('nav').innerText());
 console.log('heading:',await p.locator('h1').first().innerText());
 await p.locator('button[data-v="6"][data-act="tab"]').first().click();
 await p.click('[data-act="def-pane"][data-v="content"]');
 await p.click('[data-act="def-inspect"]');console.log(await p.innerText('#def-result'));
 }finally{await b.close()}
})()
