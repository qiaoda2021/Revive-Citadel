'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');

test('Edge · 长账号、键盘登录、菜单焦点和本机资源，覆盖手机、平板与桌面',async t=>{
  const {workspace}=await import('./server.mjs');
  const {server,auth}=workspace({interval:0});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:640},reducedMotion:'reduce'});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.continue();
    errors.push('外部资源 '+url.origin);
    return route.abort();
  });

  const button=name=>page.getByRole('button',{name,exact:true});
  const press=async control=>{
    await control.focus();
    await page.keyboard.press('Enter');
  };
  const fit=async width=>{
    await page.setViewportSize({width,height:width===320?640:900});
    const overflow=await page.evaluate(async()=>{
      await document.fonts.ready;
      const nodes=document.querySelectorAll('html,main,form,header,.bar,.card,.row,nav,dialog[open],footer');
      return [...nodes].filter(el=>el.scrollWidth>el.clientWidth+1)
        .map(el=>el.id||el.className||el.tagName);
    });
    assert.deepEqual(overflow,[],width+'px '+page.url());
  };
  const owner='纸鹤文具'.repeat(8);
  const password=randomUUID();
  async function signIn(name,secret){
    await page.getByLabel('用户名').fill(name);
    await page.keyboard.press('Tab');
    const field=page.getByLabel('密码');
    assert.ok(await field.evaluate(el=>document.activeElement===el&&el.type==='password'));
    await field.fill(secret);
    await page.keyboard.press('Enter');
    await page.locator('.shell').waitFor();
  }
  async function logout(){
    await press(button('退出'));
    await page.locator('#login').waitFor();
  }

  await page.goto(origin+'/revive');
  await page.locator('#setup').waitFor();
  await fit(320);
  await page.getByLabel('初始化码').fill(auth.setupKey);
  await signIn(owner,password);
  await fit(1440);
  await fit(768);
  await fit(320);

  // A previous version's result must not appear as a successful check
  // for a newly changed rule set. Only substitute this local read response.
  const summary=page.locator('.inspection');
  await summary.locator('h2').filter({hasText:'全部通过'}).waitFor();
  const changeRun=async(update,expected)=>{
    await page.route('**/api/revive/state?*',async route=>{
      const response=await route.fetch();
      const data=await response.json();
      update(data);
      await route.fulfill({response,json:data});
    },{times:1});
    await press(button('刷新'));
    await summary.locator('h2').filter({hasText:expected}).waitFor();
    assert.equal(await page.locator('.inspection.pass').count(),0);
    await fit(320);
  };
  await changeRun(data=>data.lastRun.version--,'新规则待巡检');
  await changeRun(data=>data.lastRun.checks[0].ok=false,'1 项检查需要复核');
  await changeRun(data=>data.lastRun=null,'等待首次巡检');
  assert.equal(await summary.locator('[data-a="run"]').count(),0);
  await press(button('立即巡检'));
  await page.locator('dialog[open] .test').first().waitFor();
  await page.keyboard.press('Escape');
  await summary.locator('h2').filter({hasText:'全部通过'}).waitFor();
  await logout();
  for(const width of [1440,768,320])await fit(width);
  await press(page.getByRole('link',{name:'注册顾客账号'}));
  await page.locator('#register').waitFor();
  await fit(320);
  await signIn('W'.repeat(32),randomUUID());
  await fit(1440);
  await fit(320);
  await logout();
  await signIn(owner,password);

  const menu=button('菜单');
  const drawer=page.getByRole('dialog',{name:'工作台'});
  await press(menu);
  await drawer.waitFor();
  await fit(320);
  assert.ok(await drawer.evaluate(el=>el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  assert.ok(await menu.evaluate(el=>document.activeElement===el));
  await page.keyboard.press('Enter');
  await press(drawer.getByRole('link',{name:'风险与修复'}));
  await drawer.waitFor({state:'hidden'});
  await page.getByRole('searchbox',{name:'搜索'}).waitFor();
  await fit(320);
  assert.deepEqual(errors,[]);
});
