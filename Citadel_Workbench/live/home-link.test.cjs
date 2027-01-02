const test=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {chromium}=require('playwright');

test('Edge · 官网往返和接入中心演示入口，覆盖身份切换与手机布局',async t=>{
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
  const demo=page.getByRole('link',{name:'接入中心演示版',exact:true});
  const demoUrl=origin+'/revive/demo/';
  await page.context().route(demoUrl+'**',route=>{
    const file=route.request().url().slice(demoUrl.length)||'index.html';
    if(!['index.html','app.js','app.css','crane.svg'].includes(file))return route.abort();
    return route.fulfill({path:join(__dirname,'../../Revive_Defense/showcase',file)});
  });
  const visitDemo=async()=>{
    const current=page.url();
    const [tab]=await Promise.all([page.context().waitForEvent('page',{timeout:7000}),demo.tap()]);
    await tab.waitForSelector('[data-action="add"]',{timeout:7000});
    assert.equal(tab.url(),demoUrl);
    assert.ok(await tab.evaluate(()=>window.opener===null&&document.referrer===''));
    await tab.close();
    assert.equal(page.url(),current);
  };
  const fit=async()=>{
    await back.waitFor();
    assert.equal(await back.getAttribute('href'),'/?lang=zh');
    const rect=await back.boundingBox();
    assert.ok(rect.height>=44&&rect.y>=0&&rect.y+rect.height<page.viewportSize().height);
    await demo.waitFor();
    assert.equal(await demo.getAttribute('href'),'/revive/demo/');
    const box=await demo.boundingBox();
    assert.ok(box.height>=44&&box.x>=0&&box.x+box.width<=page.viewportSize().width);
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
  await visitDemo();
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
  for(const width of [320,360,375,390,430,768,1440]){
    await page.setViewportSize({width,height:850});
    await fit();
    const tools=await page.locator('.bar .tools').boundingBox();
    const entry=await demo.boundingBox();
    assert.ok(Math.abs(tools.y-entry.y)<5&&entry.x+entry.width<=tools.x,'顶部按钮同排且互不遮挡 · '+width);
  }
  await visitDemo();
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
  await visitDemo();
  await back.tap();
  await page.waitForURL(origin+'/?lang=zh');
  online=false;
  await page.goto(origin+'/revive.html');
  await page.waitForSelector('.shell');
  assert.equal(await back.count(),0);
  assert.equal(await demo.count(),0);
});
