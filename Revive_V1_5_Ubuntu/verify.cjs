const fs=require('node:fs'),assert=require('node:assert/strict'),http=require('node:http');
const {chromium}=require('playwright');
const html=fs.readFileSync('index.html','utf8');
const policy=fs.readFileSync('revive.conf','utf8').match(/Content-Security-Policy "([^"]+)"/)[1];
const app=http.createServer((req,res)=>{if(req.url!='/'){res.writeHead(404);res.end();return}
res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Content-Security-Policy':policy});res.end(html)});
app.listen(0,'127.0.0.1',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'msedge',headless:true});
  const p=await browser.newPage({viewport:{width:1366,height:880}});
  const errors=[];
  p.setDefaultTimeout(4000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:')?route.continue():route.abort());
  const r=await p.goto('http://127.0.0.1:'+app.address().port+'/');
  assert.equal(r.status(),200);
  assert.equal(await p.locator('[data-act=tab][data-v="7"]').count(),0);
  await p.click('.login-open');
  const links=await p.locator('.role-choice').evaluateAll(a=>a.map(v=>v.href));
  const cloud='https://revive-dualguard-v11.plaidhazel4096.chatgpt.site';
  assert.deepEqual(links,['user','admin'].map(x=>cloud+'/signin-with-chatgpt?return_to=%2F'+x));
  assert.equal(await p.locator('input[type=password]').count(),0);
  await p.screenshot({path:'preview.png'});await p.keyboard.press('Escape');
  await p.click('button[data-act=tab][data-v="6"]');
  await p.setViewportSize({width:390,height:850});await p.click('.login-open');
  assert.equal(await p.locator('.role-choice').count(),2);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
  console.log('PASS: localhost 200, desktop and mobile, CSP, demo tabs, 2 HTTPS login destinations, no password field or customer tab. No live login attempted.');
 }catch(e){console.error(e);process.exitCode=1}finally{await browser?.close();app.close()}
});
