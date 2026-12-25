const {chromium}=require('playwright'),fs=require('fs'),a=require('node:assert/strict'),crypto=require('node:crypto');
const ip='https://39.109.58.35';
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true});
 try{
  const p=await b.newPage({viewport:{width:1366,height:880}});p.setDefaultTimeout(10000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,100))});
  const verify=async(r,name)=>{a.equal(r.status(),200);const bytes=await r.body();a.ok(bytes.equals(fs.readFileSync('bundle/'+name)));console.log('HTTPS 200',r.url(),crypto.createHash('sha256').update(bytes).digest('hex'))};
  const r=await p.goto('http://39.109.58.35/?lang=zh');a.equal(p.url(),ip+'/?lang=zh');await verify(r,'index.html');
  await p.waitForSelector('#dna');await p.waitForSelector('#split');a.equal(await p.getAttribute('html','lang'),'zh');await p.screenshot({path:'live-cn.png'});
  await p.click('#flow');await p.click('[data-step="4"]');a.ok((await p.innerText('#explain')).includes('验证'));
  await p.click('[data-opt="2"]');await p.click('#run');a.equal(await p.locator('#review li b.pass').count(),3);
  await p.click('#rollback');a.ok((await p.innerText('#review')).includes('回滚'));
  await p.click('#lang');a.equal(await p.getAttribute('html','lang'),'en');
  const nav=p.waitForResponse(ip+'/revive');await p.click('header a[href="/revive"]');await verify(await nav,'revive.html');
  await p.click('.login-open');a.equal(await p.locator('.role-choice').count(),2);
  for(const x of await p.locator('.role-choice').evaluateAll(els=>els.map(e=>e.href)))a.ok(x.startsWith('https://revive-dualguard-v11.plaidhazel4096.chatgpt.site/signin-with-chatgpt?'));
  await p.keyboard.press('Escape');await p.click('a[href="/#lab"]');await p.waitForSelector('#lab');a.equal(p.url(),ip+'/#lab');
  await p.setViewportSize({width:390,height:840});a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));a.deepEqual(errors,[]);
  console.log('PASS: HTTP to HTTPS, CN/EN, cycle, three order checks, simulated rollback, demo, login links only, return to lab, mobile width.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
