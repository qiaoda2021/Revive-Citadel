const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const base='https://39.109.58.35';
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
  const ctx=await browser.newContext({baseURL:base,viewport:{width:360,height:800}});
  const get=async(path,code=200)=>{
   const r=await ctx.request.get(path,{maxRedirects:0,timeout:15000});
   assert.equal(r.status(),code,path);
   return r;
  };
  const home=await get('/');
  assert.equal(createHash('sha256').update(await home.body()).digest('hex'),'a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70');
  assert.match(home.headers()['content-security-policy'],/connect-src 'none'/);
  for(const path of ['/revive','/revive/','/revive.html','/revive/app.js','/revive/app.css']){
    const r=await get(path);
    const file=path.includes('/app.')?path.slice(8):'index.html';
    assert.ok((await r.body()).equals(readFileSync(join(__dirname,'..','live',file))),path);
    assert.match(r.headers()['content-security-policy'],/connect-src 'self'/);
    assert.doesNotMatch(r.headers()['content-security-policy'],/connect-src 'none'/);
  }
  for(const path of ['/user','/admin','/admin/','/admin/products','/admin/orders','/admin/customers']){
    assert.equal((await get(path,302)).headers().location,'https://revive-dualguard-v11.plaidhazel4096.chatgpt.site'+path);
  }
  const info=await (await get('/api/revive/session')).json();
  assert.equal(info.online,true);assert.equal(info.user,null);
  const shop=await (await get('/api/revive/shop')).json();
  assert.ok(Array.isArray(shop.products));assert.deepEqual(shop.customers,[]);assert.deepEqual(shop.orders,[]);
  console.log('HTTPS OK, original homepage, redirects, CSP, app files, session and storefront verified.');
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  page.setDefaultTimeout(15000);
  for(const width of [360,1440]){
   await page.setViewportSize({width,height:850});
   await page.goto('/revive');
   await page.waitForSelector('form#login');
   await page.locator('a[href="#register"]').click();await page.waitForSelector('form#register');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(info.setup){
    await page.goto('/revive#setup');await page.waitForSelector('form#setup');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   console.log('Edge OK',width);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
