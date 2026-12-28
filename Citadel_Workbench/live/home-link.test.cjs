const test=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {chromium}=require('playwright');

test('Edge · 从集团官网进入并返回，覆盖身份切换与手机布局',async t=>{
  const {workspace}=await import('./server.mjs');
  const {server,auth}=workspace({interval:0});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  t.after(()=>server.close());
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  page.setDefaultTimeout(7000);
  let online=true;
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/')return route.fulfill({
      path:join(__dirname,'../../Citadel_Deploy_35/bundle/index.html'),
      headers:{'Referrer-Policy':'no-referrer'}
    });
    if(url.pathname==='/api/revive/session'){
      const res=await route.fetch();
      return route.fulfill({json:{...await res.json(),online}});
    }
    return route.continue();
  });
  const back=page.getByRole('link',{name:'返回官网',exact:true});
  const fit=async()=>{
    await back.waitFor();
    assert.equal(await back.getAttribute('href'),'/?lang=zh');
    const rect=await back.boundingBox();
    assert.ok(rect.height>=44&&rect.y>=0&&rect.y+rect.height<page.viewportSize().height);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  const enter=async path=>{
    await page.goto(origin+path);
    await page.locator('header a[href="/revive"]').first().tap();
    await page.waitForSelector('#login');
    assert.equal(await page.evaluate(()=>document.referrer),'');
    await fit();
  };
  const submit=async(name,button)=>{
    await page.fill('[name=name]',name);
    await page.fill('[name=password]','only-for-test-account');
    await page.getByRole('button',{name:button,exact:true}).tap();
    await page.waitForSelector('.shell');
  };

  await enter('/');
  await back.tap();
  await page.waitForURL(origin+'/?lang=zh');
  await enter('/?lang=zh');
  await page.click('[href="#register"]');
  await page.waitForSelector('#register');
  await fit();
  await back.tap();
  await page.waitForURL(origin+'/?lang=zh');
  await page.goto(origin+'/revive#setup');
  await page.waitForSelector('#setup');
  await fit();
  await page.fill('[name=key]',auth.setupKey);
  await submit('店主','设置店主账号');
  for(const width of [320,360,390,768,1440]){
    await page.setViewportSize({width,height:850});
    await fit();
  }
  await back.click();
  await page.waitForURL(origin+'/?lang=zh');
  await page.goto(origin+'/revive/');
  await page.getByRole('button',{name:'退出'}).click();
  await page.waitForSelector('#login');
  await enter('/');
  await page.setViewportSize({width:320,height:700});
  await page.click('[href="#register"]');
  await page.waitForSelector('#register');
  await fit();
  await submit('顾客','注册顾客账号');
  await fit();
  await back.tap();
  await page.waitForURL(origin+'/?lang=zh');
  online=false;
  await page.goto(origin+'/revive.html');
  await page.waitForSelector('.shell');
  assert.equal(await back.count(),0);
});
