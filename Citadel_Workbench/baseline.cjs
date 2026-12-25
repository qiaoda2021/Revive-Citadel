const {chromium}=require('playwright'),a=require('assert/strict'),fs=require('fs'),hash=s=>require('crypto').createHash('sha256').update(s).digest('hex');
(async()=>{const b=await chromium.launch({channel:'msedge'});try{
 const p=await b.newPage({viewport:{width:1440,height:940}});p.setDefaultTimeout(10000);
 for(const [url,name] of [['/?lang=zh','bundle/index.html'],['/revive','simple/revive.html']]){
 const r=await p.goto('https://39.109.58.35'+url); a.equal(r.status(),200);const s=await r.body();console.log(r.status(),url,hash(s));a.ok(s.equals(fs.readFileSync('../Citadel_Deploy_35/'+name)))}
 await p.screenshot({path:'before.png'});console.log(await p.innerText('h1'));await p.click('[data-act="ez-check"]');console.log(await p.innerText('#ez-verdict'));await p.click('[data-act="ez-correct"]');console.log(await p.innerText('#ez-verdict'));await p.click('[data-act="ez-tools"]');a.equal(await p.locator('.ez-tool').count(),6)
 }finally{await b.close()}})()
