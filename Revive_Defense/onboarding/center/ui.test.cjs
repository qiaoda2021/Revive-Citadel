
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');

async function start(t,width,options={}){
  const {startCenter}=await import('./server.mjs');
  const app=await startCenter(options);
  t.after(()=>app.close());
  const browser=await chromium.launch({channel:'msedge',headless:true});
  t.after(()=>browser.close());
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height:mobile?844:950},hasTouch:mobile,isMobile:mobile});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===app.origin||url.protocol==='blob:')return route.continue();
    errors.push('Unexpected off-site request');
    return route.abort();
  });
  t.after(()=>assert.deepEqual(errors,[]));
  page.setDefaultTimeout(12000);
  const click=selector=>mobile?page.tap(selector):page.click(selector);
  const ready=async action=>{
    await page.waitForSelector('#next[data-action="'+action+'"]:enabled');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'页面溢出 '+width+' '+action);
  };
  const next=async action=>{
    await ready(action);
    await click('#next');
  };
  const shot=async name=>{
    if(!process.env.REVIVE_CENTER_SHOTS)return;
    await page.screenshot({path:join(process.env.REVIVE_CENTER_SHOTS,name+'-'+width+'.png'),animations:'disabled',fullPage:true});
  };
  await page.goto(app.url);
  await ready('add');
  assert.equal(page.url(),app.origin+'/');
  return {page,click,ready,next,shot};
}

for(const width of [1440,390,320]){
  test('接入中心本机演练、刷新及重置 · '+width,async t=>{
    const {page,click,ready,next,shot}=await start(t,width);
    await shot('start');
    for(const action of ['add','verify','install','check','observe'])await next(action);
    await ready('approve');
    assert.equal(await page.locator('#rules .pass').count(),5);
    await shot('rules');
    await page.reload();
    await next('approve');
    await next('activate');
    await ready('probe');
    assert.equal(await page.textContent('#blocked'),'1');
    await shot('result');
    for(let i=2;i<=4;i++){
      await next('probe');
      await page.waitForFunction(n=>document.querySelector('#blocked').textContent===String(n),i);
    }
    assert.equal(await page.isVisible('#next'),false);
    await click('#reset');
    await click('#cancel-reset');
    assert.equal(await page.textContent('#blocked'),'4');
    await click('#reset');
    await click('#confirm-reset');
    await ready('add');
    await page.evaluate(()=>sessionStorage.clear());
    await page.reload();
    await page.waitForSelector('#gate-title');
    await page.waitForSelector('#retry',{state:'hidden'});
    assert.equal(await page.isVisible('#wizard'),false);
  });
}

test('复制标签页后重置换店，旧页不能下载新店文件，当前页只保留新店资料',async t=>{
  let txt='';
  const {page,click,ready,next}=await start(t,1100,{
    lookup:()=>[[txt]],
    build:({site})=>Buffer.from('fixture '+site.id+' '+site.origin)
  });
  const prepare=async (name,domain)=>{
    await click('label:has(#server)');
    await page.fill('#name',name);
    await page.fill('#origin',domain);
    await next('add');
    await ready('verify');
    txt=await page.textContent('#challenge-value');
    await next('verify');
    await next('build');
    await ready('install');
    return page.textContent('#site-id');
  };
  const first=await prepare('旧店','first.merchant.cn');
  // A same-origin popup gets a copy of sessionStorage without a second ticket.
  const origin=new URL(page.url()).origin;
  const [old]=await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate(()=>{window.open('/','_blank')})
  ]);
  old.setDefaultTimeout(12000);
  await old.waitForSelector('#kit-link');
  assert.equal(await old.textContent('#site-id'),first);
  const oldDownloads=[];
  old.on('download',file=>oldDownloads.push(file.suggestedFilename()));
  await page.setInputFiles('#receipt',{name:'receipt.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await click('#reset');
  await click('#confirm-reset');
  await ready('add');
  for(const field of ['#name','#origin','#receipt'])assert.equal(await page.inputValue(field),'');
  for(const field of ['#store-name','#store-address','#site-id','#digest','#kit-file','#challenge-host','#challenge-value'])
    assert.ok(!(await page.textContent(field)),'重置后应清空 '+field);
  const second=await prepare('新店','second.merchant.cn');
  assert.notEqual(second,first);
  for(const type of ['kit','guide']){
    const [response]=await Promise.all([
      old.waitForResponse(origin+'/api/'+type),
      old.click('#'+type+'-link')
    ]);
    assert.equal(response.status(),409);
    assert.equal(response.request().headers()['x-revive-site'],first);
    assert.match(response.headers()['content-type'],/^application\/json/);
    assert.equal(response.headers()['content-disposition'],undefined);
    await old.locator('#error').filter({hasText:'请刷新'}).waitFor();
  }
  const [kit]=await Promise.all([page.waitForEvent('download'),click('#kit-link')]);
  try{
    assert.equal(kit.suggestedFilename(),'revive-'+second+'.tgz');
    assert.equal(readFileSync(await kit.path(),'utf8'),'fixture '+second+' https://second.merchant.cn');
  }finally{await kit.delete()}
  assert.deepEqual(oldDownloads,[]);
  await old.reload();
  await old.waitForSelector('#kit-link');
  assert.equal(await old.textContent('#site-id'),second);
  assert.equal(await old.textContent('#store-name'),'新店');
  assert.equal(await old.inputValue('#origin'),'');
  assert.ok(!(await old.textContent('body')).includes(first));
});

test('手机自有服务器向导，离线替身验证域名及收据，真实安装包和签名批准文件',async t=>{
  const {digest,receipt}=await import('./proof.mjs');
  let txt='';
  const {page,click,ready,next}=await start(t,320,{lookup:()=>[[txt]]});
  const download=async selector=>{
    const [data]=await Promise.all([page.waitForEvent('download'),click(selector)]);
    return [data.suggestedFilename(),readFileSync(await data.path())];
  };
  const upload=async (name,value)=>{
    await page.setInputFiles('#receipt',{name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  };
  await click('label:has(#server)');
  await page.fill('#name','纸鹤文具店');
  await page.fill('#origin','shop.merchant.cn');
  await next('add');
  await next('verify');
  await page.waitForSelector('#error');
  txt=await page.textContent('#challenge-value');
  await next('verify');
  await next('build');
  await ready('install');
  const [name,bytes]=await download('#kit-link');
  assert.equal(await page.textContent('#digest'),digest(bytes));
  const tar=process.platform==='win32'?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
  const binding=JSON.parse(execFileSync(tar,['-xOzf','-','--','binding.json'],{input:bytes,windowsHide:true}));
  assert.equal(name,'revive-'+binding.site.id+'.tgz');
  const [guideName,guide]=await download('#guide-link');
  assert.equal(guideName,'revive-'+binding.site.id+'.md');
  assert.ok(guide.includes(digest(bytes))&&guide.includes(binding.site.id+'-agent'));
  assert.ok(!guide.includes(binding.receiptKey)&&!guide.includes('<id>'));
  const checks=[{title:'测试收据',detail:'模拟服务器',passed:true}];
  await upload('receipt.json',{});
  await next('install');
  await page.waitForSelector('#error');
  await upload('receipt.json',receipt(binding,'install',checks));
  for(const action of ['install','check','observe','approve'])await next(action);
  await ready('activate');
  const [approvalName,first]=await download('#approval-link');
  assert.equal(approvalName,'approval.json');
  await click('#reapprove');
  await ready('activate');
  const [,second]=await download('#approval-link');
  assert.notEqual(digest(first),digest(second));
  await upload('active.json',receipt(binding,'active',checks,JSON.parse(second)));
  await next('activate');
  await page.waitForSelector('#success');
  assert.match(await page.textContent('#outcome'),/收据已通过/);
  assert.equal(await page.isVisible('#events'),false);
});
