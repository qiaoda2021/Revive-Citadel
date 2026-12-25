const test=require('node:test'),a=require('node:assert/strict'),dna=require('./engine.js');
test('Three business invariants · 9 policies · 3 candidate versions',()=>{
 for(const [i,list] of dna.rules.entries())for(const v of [1,2,3]){
  const results=list.map(x=>dna.run(i,x,v));a.deepEqual(results.filter(r=>r.ok).map(r=>r.policy),[dna.spec[i].good]);
  for(const r of results)a.equal(r.cases.length,3)
 }
});
test('Rules need explicit demo approval, revalidation and deduplication',()=>{
 const valid={...dna.run(0,'owner',1),approved:true};
 a.equal(dna.validate([valid,valid,{...valid,approved:false,version:2},{...valid,version:3,policy:'closed'},null,'wrong']).length,1);
 a.throws(()=>dna.run(1,'owner',1));
});
test('Integrated homepage, interactive lab, demo, store and admin route separation',async()=>{
 const app=(await import('./integrated.mjs')).default;
 const {chromium}=require('playwright');const browser=await chromium.launch({channel:'msedge'});
 try{
  const p=await browser.newPage({viewport:{width:1366,height:960}});p.setDefaultTimeout(6000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
   const u=route.request().url();if(!u.startsWith('https://example.invalid/'))return route.abort();
   const r=await app.fetch(new Request(u),{});await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()})
  });
  await p.goto('https://example.invalid/');await p.waitForSelector('#split');
  a.equal(await p.locator('header a[href="/revive"]').count(),1);
  await p.click('header a[href="/revive"]');await p.waitForSelector('.login-open');await p.click('a[href="/#lab"]');
  await p.click('[data-opt="2"]');await p.click('#run');await p.click('#approve');await p.waitForSelector('#trail details');
  await p.click('a[href="/user"]');await p.waitForSelector('a[href*="signin-with-chatgpt"]');
  await p.goto('https://example.invalid/admin');a.equal(await p.locator('a[href*="signin-with-chatgpt"]').count(),1);
  a.deepEqual(errors,[])
 }finally{await browser.close()}
})
