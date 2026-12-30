'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');

async function fixture(t,width){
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
  const context=await browser.newContext({viewport:{width,height:mobile?844:960},hasTouch:mobile,isMobile:mobile,
    acceptDownloads:true,reducedMotion:'reduce'});
  const page=await context.newPage();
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
  const downloadReport=async(hours,{history=true,proof=false,logins=false}={})=>{
    const report=page.locator('main header a[download]');
    assert.equal(await report.getAttribute('href'),'/api/revive/report?hours='+hours);
    if(history){
      const hint=await page.innerText('main header p');
      assert.ok(hint.includes('最近 '+hours+' 小时的业务请求'));
      assert.ok(hint.includes('全部操作和检查')&&hint.includes('不含网关拦截记录'));
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.REVIVE_REPORT_SHOTS&&proof)
      await page.screenshot({path:join(process.env.REVIVE_REPORT_SHOTS,'report-'+width+'.png'),animations:'disabled'});
    const [download]=await Promise.all([page.waitForEvent('download'),click('main header a[download]')]);
    const data=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(download.suggestedFilename(),'Revive-'+data.now+'.json');
    assert.equal(data.hours,hours);
    assert.equal(data.trend.length,hours);
    const rows=logins?data.traffic.filter(r=>r.at<=now):data.traffic;
    assert.deepEqual(rows.map(r=>r.endpoint),hours===6?['shop']:['shop','order']);
    assert.equal(data.trend.reduce((n,b)=>n+b.denied,0),hours===6?0:1);
    assert.ok(data.activity.some(r=>r.at===now-30*hour));
    assert.ok(data.inspections.some(r=>r.at===now-30*hour));
    assert.ok(!Object.hasOwn(data,'defense'));
  };
  await page.goto(origin+'/revive#traffic');
  await period(24);
  return {page,origin,account,post,nav,click,period,select,downloadReport};
}

for(const width of [1440,320]){
test('Edge · 访问防护与操作记录共用时段，下载 6/24 小时 JSON · '+width,async t=>{
  const {page,account,post,nav,click,period,select,downloadReport}=await fixture(t,width);
  for(const hours of [6,24]){
    await select(hours);
    await nav('history');
    await downloadReport(hours,{proof:hours===6});
    await nav('traffic');
    await period(hours);
  }

  await select(6);
  await nav('home');
  await downloadReport(24,{history:false});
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

test('Edge · 时段切换中立即导航，双向延迟不影响报告和总览 · '+width,async t=>{
  const {page,origin,nav,click,period,downloadReport}=await fixture(t,width);
  for(const hours of [6,24]){
    const url=origin+'/api/revive/state?hours='+hours;
    // Delay only the first request, not the new history page's own read.
    await page.route(url,async route=>{
      const response=await route.fetch();
      await new Promise(resolve=>setTimeout(resolve,700));
      await route.fulfill({response});
    },{times:1});
    const [first]=await Promise.all([page.waitForRequest(url),click('[data-a="hours"][data-v="'+hours+'"]')]);
    await nav('history');
    await downloadReport(hours);
    await (await first.response()).finished();
    assert.equal(await page.getAttribute('main header a[download]','href'),'/api/revive/report?hours='+hours);
    await nav('home');
    await downloadReport(24,{history:false});
    await nav('traffic');
    await period(hours);
  }
});

test('Edge · 快速更改时段忽略迟到的失败，当前请求失败后保留原时段并可重试 · '+width,async t=>{
  const {page,origin,nav,click,period,select,downloadReport}=await fixture(t,width);
  const url=h=>origin+'/api/revive/state?hours='+h;
  const choose=h=>click('[data-a="hours"][data-v="'+h+'"]');
  const failed={status:503,json:{error:'时段读取失败'}};
  const hold=Promise.withResolvers();
  await page.route(url(6),async route=>{
    await hold.promise;
    await route.fulfill({status:503,json:{error:'已过期的请求'}});
  },{times:1});
  const [first]=await Promise.all([page.waitForRequest(url(6)),choose(6)]);
  try{
    await Promise.all([page.waitForResponse(url(24)),choose(24)]);
    await period(24);
  }finally{hold.resolve()}
  await (await first.response()).finished();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.doesNotMatch(await page.locator('#toast').innerText(),/已过期的请求/);
  await page.route(url(6),route=>route.fulfill(failed),{times:1});
  await choose(6);
  await page.locator('#toast').filter({hasText:'时段读取失败'}).waitFor();
  await period(24);
  await nav('history');
  await downloadReport(24);
  await nav('traffic');
  await select(6);
  await nav('history');
  await downloadReport(6);
});

test('Edge · 另一标签退出并用同一店主重登，原标签重置时段 · '+width,async t=>{
  const {page,origin,account,nav,period,select,downloadReport}=await fixture(t,width);
  await select(6);
  const other=await page.context().newPage();
  await other.goto(origin+'/revive#traffic');
  await other.waitForSelector('.chart');
  await other.click('[data-a="logout"]');
  await other.fill('#login [name=name]',account.name);
  await other.fill('#login [name=password]',account.password);
  await other.click('#login button');
  await other.waitForSelector('.shell');
  await page.bringToFront();
  await nav('history');
  await downloadReport(24,{logins:true});
  await nav('traffic');
  await period(24);
  // A still-visible report may be clicked before the next visibility check.
  await select(6);
  await nav('history');
  const logout=await other.request.post(origin+'/api/revive/logout',{headers:{origin},data:{}});
  assert.equal(logout.status(),200);
  const login=await other.request.post(origin+'/api/revive/login',{headers:{origin},data:account});
  assert.equal(login.status(),200);
  const exports=[];
  page.on('download',file=>exports.push(file.url()));
  await page.locator('main header a[download]').click();
  await page.locator('main header a[href$="hours=24"]').waitFor();
  assert.deepEqual(exports,[]);
  await downloadReport(24,{logins:true});
  assert.deepEqual(exports,[origin+'/api/revive/report?hours=24']);
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie.length]),[0,0,0]);
});
}
