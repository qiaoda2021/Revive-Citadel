'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');

for(const width of [1440,320])test('Edge · 访问防护与操作记录共用时段，下载 6/24 小时 JSON · '+width,async t=>{
  const {workspace}=await import('./server.mjs');
  const {protect}=await import('../../Revive_Defense/defend.mjs');
  const dir=await mkdtemp(join(tmpdir(),'revive-report-'));
  const filename=join(dir,'fixture.sqlite');
  const app=workspace({filename,interval:0});
  protect(app);
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+app.server.address().port;
  const errors=[];
  let browser;
  t.after(async()=>{
    await browser?.close();
    await new Promise(resolve=>app.server.close(resolve));
    await rm(dir,{recursive:true,force:true,maxRetries:3});
    assert.deepEqual(errors,[]);
  });
  browser=await chromium.launch({channel:'msedge'});
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height:mobile?844:960},hasTouch:mobile,isMobile:mobile,
    acceptDownloads:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().route('**/*',route=>{
    if(new URL(route.request().url()).origin===origin)return route.continue();
    errors.push('Unexpected off-site request');
    return route.abort();
  });
  const account={name:'演练店主',password:randomUUID()};
  const post=async(action,data)=>{
    const reply=await page.request.post(origin+'/api/revive/'+action,{data,headers:{origin}});
    assert.equal(reply.status(),200,action);
  };
  await post('setup',{...account,key:app.auth.setupKey});
  // Keep fixtures well away from rolling cutoffs. Exact millisecond boundaries
  // are exercised by traffic-window.test.mjs against the same SQLite queries.
  const hour=3600000,now=Date.now();
  const db=new DatabaseSync(filename);
  try{
    db.exec('DELETE FROM traffic');
    const add=db.prepare('INSERT INTO traffic VALUES(?,?,?)');
    for(const [offset,endpoint,status] of [[25,'favorite',200],[12,'order',403],[1,'shop',200]])
      add.run(now-offset*hour,endpoint,status);
    db.prepare('INSERT INTO activity(at,actor,kind,detail,level) VALUES(?,?,?,?,?)')
      .run(now-30*hour,'演练店主','演练记录','核对商品','pass');
    db.prepare('INSERT INTO inspections(at,kind,level,engine,findings) VALUES(?,?,?,?,?)')
      .run(now-30*hour,'content','pass','内置规则','[]');
  }finally{db.close()}
  const click=selector=>mobile?page.tap(selector):page.click(selector);
  const nav=async pageName=>{
    const menu=mobile&&pageName==='history';
    if(menu)await click('.dock .menu');
    await click((menu?'#drawer':mobile?'.dock':'aside')+' a[href="#'+pageName+'"]');
    await page.waitForSelector('aside a.selected[href="#'+pageName+'"]',{state:'attached'});
  };
  const period=async hours=>{
    await page.waitForSelector('.chart[aria-valuemax="'+hours+'"]');
    assert.equal(await page.getAttribute('[data-a="hours"][aria-pressed="true"]','data-v'),String(hours));
  };
  const select=async hours=>{
    await click('[data-a="hours"][data-v="'+hours+'"]');
    await period(hours);
  };
  await page.goto(origin+'/revive#traffic');
  await period(24);
  for(const hours of [6,24]){
    await select(hours);
    await nav('history');
    const report=page.locator('main header a[download]');
    assert.equal(await report.getAttribute('href'),'/api/revive/report?hours='+hours);
    const hint=await page.innerText('main header p');
    assert.ok(hint.includes('最近 '+hours+' 小时的业务请求'));
    assert.ok(hint.includes('全部操作和检查')&&hint.includes('不含网关拦截记录'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.REVIVE_REPORT_SHOTS&&hours===6)
      await page.screenshot({path:join(process.env.REVIVE_REPORT_SHOTS,'report-'+width+'.png'),animations:'disabled'});
    const [download]=await Promise.all([page.waitForEvent('download'),click('main header a[download]')]);
    const data=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(download.suggestedFilename(),'Revive-'+data.now+'.json');
    assert.equal(data.hours,hours);
    assert.equal(data.trend.length,hours);
    assert.deepEqual(data.traffic.map(r=>r.endpoint),hours===6?['shop']:['shop','order']);
    assert.equal(data.trend.reduce((n,b)=>n+b.denied,0),hours===6?0:1);
    assert.ok(data.activity.some(r=>r.at===now-30*hour));
    assert.ok(data.inspections.some(r=>r.at===now-30*hour));
    assert.ok(!Object.hasOwn(data,'defense'));
    await nav('traffic');
    await period(hours);
  }

  await select(6);
  await nav('home');
  assert.equal(await page.getAttribute('main header a[download]','href'),'/api/revive/report?hours=24');
  await nav('history');
  assert.equal(await page.getAttribute('main header a[download]','href'),'/api/revive/report?hours=6');
  // Replace the browser session in the same tab, as another local tab could.
  await post('register',{name:'演练顾客',password:randomUUID()});
  await click('[data-a="refresh"]');
  await page.waitForSelector('aside a.selected[href="#shop"]',{state:'attached'});
  assert.equal(await page.locator('a[download]').count(),0);
  await post('login',account);
  await click('[data-a="refresh"]');
  await page.waitForSelector('aside a.selected[href="#history"]',{state:'attached'});
  assert.equal(await page.getAttribute('main header a[download]','href'),'/api/revive/report?hours=24');
  await nav('traffic');
  await period(24);
});
