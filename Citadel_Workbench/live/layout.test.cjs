'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');

test('Edge · 触摸、键盘及悬停查看逐小时数据不阻塞业务刷新或重置选择',async t=>{
  const {workspace}=await import('./server.mjs');
  const {server,auth}=workspace({interval:0});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  page.setDefaultTimeout(6000);
  // Invoke the actual polling callback on demand, without a 15 s sleep.
  await page.addInitScript(()=>{
    const interval=window.setInterval.bind(window);
    window.setInterval=(fn,ms,...args)=>{
      if(ms===15000){window.pollBusiness=fn;return 0}
      return interval(fn,ms,...args);
    };
  });
  await page.goto(origin+'/revive#traffic');
  await page.locator('#setup [name=key]').fill(auth.setupKey);
  await page.locator('#setup [name=name]').fill('店主');
  await page.locator('#setup [name=password]').fill(randomUUID());
  await page.click('#setup button');
  const chart=page.locator('.chart');
  await chart.waitFor();
  const poll=async(hour,focused)=>{
    const rows=page.locator('#business .row:not(.th)');
    const before=await rows.count();
    assert.equal(await page.evaluate(async()=>(await fetch('/api/revive/shop')).status),200);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url().includes('/api/revive/state?hours=')),
      page.evaluate(()=>window.pollBusiness())
    ]);
    const {trend,traffic}=await response.json();
    await page.waitForFunction(n=>document.querySelectorAll('#business .row:not(.th)').length>n,before);
    assert.equal(await rows.count(),traffic.length);
    assert.match(await rows.first().textContent(),/shop/);
    assert.equal(await page.locator('#business h2').first().textContent(),'商城与账号 · '+trend.reduce((n,x)=>n+x.n,0)+' 次请求');
    assert.equal(await chart.getAttribute('aria-valuenow'),String(hour));
    assert.equal(await chart.evaluate(el=>el===document.activeElement),focused);
    assert.equal(await page.locator('.hour-detail span').first().textContent(),'请求 '+trend[hour-1].n+' 次');
    assert.equal(await chart.locator('g').nth(hour-1).getAttribute('class'),'current');
  };
  await chart.tap({position:{x:(await chart.boundingBox()).width-5,y:50}});
  await poll(24,true);
  await chart.press('ArrowLeft');
  await poll(23,true);
  await page.getByRole('button',{name:'6 小时'}).click();
  await page.waitForSelector('.chart[aria-valuemax="6"]');
  assert.equal(await chart.getAttribute('aria-valuenow'),'6');
  await page.setViewportSize({width:1440,height:940});
  await chart.hover({position:{x:8,y:48}});
  await poll(1,false);
  await poll(1,false);
});

test('Edge · 业务时间跨日时，图表、读屏和请求明细按毫秒对齐',async t=>{
  const {workspace}=await import('./server.mjs');
  const {server,auth}=workspace({interval:0});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:844},isMobile:true,hasTouch:true,timezoneId:'Asia/Shanghai'});
  page.setDefaultTimeout(6000);
  const setup=await page.request.post(origin+'/api/revive/setup',{headers:{origin},
    data:{key:auth.setupKey,name:'演练店主',password:randomUUID()}});
  assert.equal(setup.status(),200);
  const hour=3600000,boundary=Date.parse('2026-01-02T00:05:40.125+08:00');
  const traffic=[{at:boundary,endpoint:'shop',status:200},{at:boundary-1,endpoint:'order',status:403}];
  await page.route(origin+'/api/revive/state?hours=*',async route=>{
    const hours=Number(new URL(route.request().url()).searchParams.get('hours'));
    const trend=Array.from({length:hours},(_,i)=>({
      at:boundary+(i-1)*hour,n:i<2?1:0,denied:i===0?1:0
    }));
    await route.fulfill({json:{hours,now:boundary+(hours-1)*hour,trend,traffic}});
  });
  await page.goto(origin+'/revive#traffic');
  const chart=page.getByRole('slider',{name:'按小时查看请求'});
  const check=async(width,hours)=>{
    await page.setViewportSize({width,height:width===320?844:950});
    await page.waitForSelector('.chart[aria-valuemax="'+hours+'"]');
    const {width:w}=await chart.boundingBox();
    await chart.tap({position:{x:w/(2*hours),y:40}});
    const time=page.locator('.hour-detail time');
    assert.match(await time.innerText(),/01\/01\s+23:05:40\.125 – 01\/02\s+00:05:40\.125/);
    assert.match(await chart.getAttribute('aria-valuetext'),/00:05:40\.125，请求 1 次，拒绝 1 次$/);
    const range=await page.locator('#business-range small').allTextContents();
    assert.match(range[0],/23:05:40\.125$/);
    assert.match(range[1],/:05:40\.125$/);
    const stamps=await page.locator('#business [data-col="时间"]').allTextContents();
    assert.match(stamps[1],/00:05:40\.124$/);
    assert.match(stamps[0],/00:05:40\.125$/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.REVIVE_TRAFFIC_SHOTS){
      // Fit the whole page in the viewport so the fixed mobile dock stays at the bottom.
      await page.setViewportSize({width,height:await page.evaluate(()=>document.documentElement.scrollHeight)});
      await page.screenshot({animations:'disabled',
        path:require('node:path').join(process.env.REVIVE_TRAFFIC_SHOTS,'time-'+width+'.png')});
    }
    await chart.press('ArrowRight');
    assert.match(await time.innerText(),/00:05:40\.125 – 01\/02\s+01:05:40\.125/);
    assert.match(await chart.getAttribute('aria-valuetext'),/请求 1 次，拒绝 0 次$/);
  };
  await check(320,24);
  await page.getByRole('button',{name:'6 小时',exact:true}).tap();
  await check(1440,6);
});

test('Edge · 长账号、键盘登录、菜单焦点和本机资源，覆盖手机、平板与桌面',async t=>{
  const {workspace}=await import('./server.mjs');
  const {server,auth}=workspace({interval:0});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:640},hasTouch:true,reducedMotion:'reduce'});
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
      const nodes=document.querySelectorAll('html,main,form,header,.bar,.card,.row,aside,nav,.dock,dialog[open],footer');
      return [...nodes].filter(el=>el.scrollWidth>el.clientWidth+1)
        .map(el=>el.id||el.className||el.tagName);
    });
    assert.deepEqual(overflow,[],width+'px '+page.url());
  };
  const dock=page.locator('.dock');
  async function checkDock(expected){
    await dock.waitFor();
    const links=await dock.locator('a').evaluateAll(nodes=>nodes.map(el=>el.hash).sort());
    assert.deepEqual(links,expected);
    const small=await page.locator(':is(.bar,.dock,.inspection) :is(a,button):visible').evaluateAll(nodes=>
      nodes.filter(el=>{
        const {width,height}=el.getBoundingClientRect();
        return width<44||height<44;
      }).map(el=>el.dataset.a||el.hash||el.textContent));
    assert.deepEqual(small,[],'触控区域小于 44×44');
  }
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
  assert.equal(await dock.isVisible(),false);
  await fit(768);
  await fit(320);
  await checkDock(['#home','#orders','#risks','#traffic']);
  for(const hash of ['#traffic','#home']){
    const target='a[href="'+hash+'"]';
    await dock.locator(target).tap();
    await dock.locator(target+'[aria-current="page"]').waitFor();
    assert.equal(await dock.locator('[aria-current="page"]').count(),1);
    await fit(320);
  }

  const summary=page.locator('.inspection');
  await summary.locator('h2').filter({hasText:'全部通过'}).waitFor();
  await t.test('手机总览 · 外观切换、减少透明度和大字号',async()=>{
    const palette=async colorScheme=>{
      await page.emulateMedia({colorScheme});
      return page.locator('.stats .card').first().evaluate(el=>{
        const {color,backgroundColor}=getComputedStyle(el);
        return {color,backgroundColor};
      });
    };
    // Edge exposes these two user preferences through CDP. Detach to
    // restore the defaults before continuing the account and menu checks.
    const session=await page.context().newCDPSession(page);
    try{
      const light=await palette('light'),dark=await palette('dark');
      assert.notEqual(dark.color,light.color,'深色模式文字');
      assert.notEqual(dark.backgroundColor,light.backgroundColor,'深色模式卡片');
      await session.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
      const bars=page.locator('.bar,.dock,.dock nav,.dock button');
      assert.ok(await bars.evaluateAll(nodes=>nodes.every(el=>getComputedStyle(el).backdropFilter==='none')),
        '减少透明度时顶栏与底栏应关闭背景模糊');
      const textSize=()=>summary.locator('p').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
      const normal=await textSize();
      await session.send('Page.setFontSizes',{fontSizes:{standard:20}});
      assert.ok(await textSize()>normal,'巡检正文随浏览器默认字号增大');
      await fit(320);
      await session.send('Page.setFontSizes',{fontSizes:{standard:32}});
      for(const width of [1061,1250,1440])await fit(width);
    }finally{
      await session.detach();
      await page.emulateMedia({colorScheme:'light'});
      await fit(320);
    }
  });

  // A previous version's result must not appear as a successful check
  // for a newly changed rule set. Only substitute this local read response.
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
  await checkDock(['#orders','#shop']);
  await logout();
  await signIn(owner,password);

  const menu=button('菜单');
  const drawer=page.getByRole('dialog',{name:'工作台'});
  // The compact navigation must be reachable before potentially long order lists.
  await button('退出').focus();
  for(const control of [...await dock.locator('a').all(),menu]){
    await page.keyboard.press('Tab');
    assert.ok(await control.evaluate(el=>document.activeElement===el));
  }
  await page.keyboard.press('Enter');
  await drawer.waitFor();
  await fit(320);
  assert.ok(await drawer.evaluate(el=>{
    const style=getComputedStyle(el);
    return style.animationName==='none'||style.animationDuration==='0s';
  }),'减少动态效果时菜单应直接打开');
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
