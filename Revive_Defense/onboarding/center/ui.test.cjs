
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {execFileSync,execFile}=require('node:child_process');
const runFile=require('node:util').promisify(execFile);
const {chromium}=require('playwright');

async function start(t,width,options={},initialAction='add'){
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
  await ready(initialAction);
  assert.equal(page.url(),app.origin+'/');
  return {page,click,ready,next,shot};
}

async function storeLinks(page,origin){
  for(const [id,path] of [['#store-link','/revive'],['#console-link','/revive/security/']]){
    const link=page.locator(id);
    assert.equal(await link.isVisible(),!!origin);
    assert.equal(await link.getAttribute('href'),origin?origin+path:null);
    if(origin){
      assert.equal(await link.getAttribute('target'),'_blank');
      const rel=(await link.getAttribute('rel')).split(/\s+/);
      assert.ok(rel.includes('noopener')&&rel.includes('noreferrer'));
    }
  }
}

for(const width of [1440,390,320]){
  test('接入中心本机拦截与正常交易，刷新、追加拦截不重放交易，重置后清屏 · '+width,async t=>{
    const {page,click,ready,next,shot}=await start(t,width);
    let trials=0;
    page.on('request',request=>{
      if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/action'&&
         request.postDataJSON().action==='trial')trials++;
    });
    await shot('start');
    for(const action of ['add','verify','install','check','observe'])await next(action);
    await ready('approve');
    assert.equal(await page.locator('#rules .pass').count(),5);
    await shot('rules');
    await page.reload();
    await next('approve');
    await ready('activate');
    assert.equal(await page.isVisible('#trial'),false);
    await next('activate');
    await ready('probe');
    assert.equal(await page.textContent('#blocked'),'1');
    assert.match(await page.innerText('#probe-detail'),/HTTP 400/);
    await storeLinks(page);
    await shot('result');
    const trial=page.getByRole('button',{name:'验证正常交易',exact:true});
    const result=page.locator('#trial-result');
    assert.equal(trials,0);
    assert.ok(!await result.isVisible());
    if(width===1440)await trial.press('Enter');
    else await trial.tap();
    await result.waitFor();
    const summary=await result.innerText();
    assert.match(summary,/已退货/);
    assert.match(summary,/商城拒绝了 3 次重复提交。交易期间网关未新增拦截（1 → 1 次）/);
    assert.equal(await page.textContent('#trial-state'),'验证通过');
    assert.deepEqual(await result.locator('dd').allTextContents(),['¥25.00','¥30.00','3 → 2 → 3']);
    const repeats=result.locator('.trial-repeats');
    assert.deepEqual(await repeats.locator('strong').allTextContents(),['重复下单','重复申请退货','重复同意退货']);
    assert.deepEqual(await repeats.locator('span').allTextContents(),Array(3).fill('HTTP 409'));
    assert.deepEqual(await repeats.locator('p').allTextContents(),[
      '仍只有 1 笔订单，库存 2 件','原申请仍待处理，库存 2 件','只补回 1 件，库存 3 件'
    ]);
    assert.equal(await page.textContent('#blocked'),'1');
    assert.equal(await page.isVisible('#trial'),false);
    await ready('probe');
    await shot('trial');
    await page.reload();
    await ready('probe');
    assert.equal(await page.textContent('#blocked'),'1');
    assert.equal(await result.innerText(),summary);
    assert.equal(await page.isVisible('#trial'),false);
    for(let i=2;i<=4;i++){
      await next('probe');
      await page.waitForFunction(n=>document.querySelector('#blocked').textContent===String(n),i);
      assert.equal(await result.innerText(),summary);
    }
    assert.equal(trials,1);
    assert.equal(await page.isVisible('#next'),false);
    await click('#reset');
    await click('#cancel-reset');
    assert.equal(await page.textContent('#blocked'),'4');
    await click('#reset');
    await click('#confirm-reset');
    await ready('add');
    assert.equal(await result.isVisible(),false);
    assert.doesNotMatch(await result.textContent(),/已退货|未新增拦截|重复提交保护|HTTP 409/);
    assert.equal(await page.textContent('#blocked'),'');
    assert.doesNotMatch(await page.textContent('#probe-detail'),/HTTP 400/);
    await page.evaluate(()=>sessionStorage.clear());
    await page.reload();
    await page.waitForSelector('#gate-title');
    await page.waitForSelector('#retry',{state:'hidden'});
    assert.equal(await page.isVisible('#wizard'),false);
  });
}

test('接入中心交易回执缺失或不一致时不显示通过，刷新只读取结果',async t=>{
  const {page,click,next,ready}=await start(t,390);
  for(const action of ['add','verify','install','check','observe','approve','activate'])await next(action);
  await ready('probe');
  let trials=0;
  page.on('request',request=>{
    if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/action'&&
       request.postDataJSON().action==='trial')trials++;
  });
  await click('#trial');
  await page.waitForSelector('#trial-result .trial-repeats');
  const url=new URL('/api/state',page.url()).href;
  for(const change of [
    state=>{state.trial={ok:false}},
    state=>{delete state.trial.paidCents},
    state=>{delete state.trial.duplicates.return},
    state=>{state.trial.duplicates.order.status=200},
    state=>{state.trial.duplicates.decision.stock++},
    state=>{state.trial.blockedAfter++}
  ]){
    await page.route(url,async route=>{
      const response=await route.fetch();
      const state=await response.json();
      change(state);
      await route.fulfill({response,json:state});
    },{times:1});
    await page.reload();
    await ready('probe');
    assert.equal(await page.textContent('#trial-state'),'未能确认');
    assert.match(await page.textContent('#trial-result'),/本轮不会再次下单/);
    assert.equal(await page.locator('.trial-repeats').count(),0);
    assert.equal(await page.isVisible('#trial'),false);
  }
  await page.reload();
  await ready('probe');
  assert.equal(await page.textContent('#trial-state'),'验证通过');
  assert.equal(trials,1);
});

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
  await old.bringToFront();
  await old.waitForSelector('#kit-commands',{state:'hidden'});
  assert.equal(await old.textContent('#relay-command'),'');
  await old.reload();
  await old.waitForSelector('#kit-link');
  assert.equal(await old.textContent('#site-id'),second);
  assert.equal(await old.textContent('#store-name'),'新店');
  assert.equal(await old.inputValue('#origin'),'');
  assert.ok(!(await old.textContent('body')).includes(first));
});

for(const width of [1440,390])test('自动接流与撤回 · 测试收据通过本机管道回传 · '+width,async t=>{
  const {receive,check}=await import('./receive.mjs');
  const {receipt,verifyApproval,managedScope}=await import('./proof.mjs');
  let txt='',binding;
  const {page,click,ready,next,shot}=await start(t,width,{lookup:()=>[[txt]],
    build:b=>{binding=b;return Buffer.from('fixture')}});
  const checks=[{title:'隔离演练',detail:'仅限测试环境',passed:true}];
  const relay=async(kind,approval)=>{
    const command=await page.textContent('#relay-command');
    const [,port,id,revision,op]=command.match(/receive\.mjs (\d+) (rv-[0-9a-f]{12}) (\d+) --check (\w+)/);
    assert.ok(command.includes('sudo -n /opt/revive/node /root/revive-kit-'+id+'/connect.mjs '+op));
    await check(port,id,revision,op);
    await assert.rejects(check(port,id,revision,op==='doctor'?'deploy':'doctor'));
    await assert.rejects(check(port,id,String(Number(revision)-1),op));
    assert.equal(id,binding.site.id);
    const envelope=receipt(binding,kind,checks,approval);
    const frame='REVIVE1 '+Buffer.from(JSON.stringify(envelope)).toString('base64url')+'\n';
    await assert.rejects(receive(port,id,revision,['REVIVE1 e30\n']));
    await assert.rejects(receive(port,id,String(Number(revision)-1),[frame]));
    if(width===1440&&process.platform==='win32'){
      // Run the displayed PowerShell pipeline with a synthetic frame and no network transport.
      const script=command.replace('ssh -T ', 'Send-Fixture -T ');
      assert.doesNotMatch(script,/\bssh\b/i);
      const invoke=()=>runFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',
        'function Send-Fixture { Write-Output $env:TEST_FRAME; Write-Host "SENT" }; '+script],
        {windowsHide:true,cwd:join(__dirname,'../../..'),env:{...process.env,TEST_FRAME:frame.trimEnd()}});
      assert.match((await invoke()).stdout,/SENT/);
      const stale=await invoke().catch(e=>e);
      assert.doesNotMatch(stale.stdout,/SENT/);
    }else await receive(port,id,revision,[frame.replace('\n','\r\n')]);
    await assert.rejects(check(port,id,revision,op));
    await assert.rejects(receive(port,id,revision,[frame]));
  };
  await click('label:has(#server)');
  await page.fill('#name','纸鹤文具店');
  await page.fill('#origin','shop.revive.example.edu');
  await next('add');
  await ready('verify');
  txt=await page.textContent('#challenge-value');
  await next('verify');
  await next('build');
  await ready('install');
  await click('#relay summary');
  assert.match(await page.textContent('#relay-command'),/doctor --report/);
  assert.equal(await page.textContent('#doctor-command'),'sudo /opt/revive/node /root/revive-kit-'+binding.site.id+'/connect.mjs doctor');
  await relay('ready');
  await next('check');
  await next('observe');
  await ready('approveIngress');
  await shot('permission');
  await next('approveIngress');
  await ready('activate');
  await storeLinks(page);
  assert.ok(await page.isVisible('#deploy-actions'));
  assert.ok(!(await page.isVisible('#manual-actions')));
  assert.ok((await page.textContent('#deploy-command')).endsWith('--confirm-'+binding.site.id));
  await shot('guided');
  const [file]=await Promise.all([page.waitForEvent('download'),click('#approval-link')]);
  const approval=JSON.parse(readFileSync(await file.path(),'utf8'));
  verifyApproval(binding,approval,Date.now(),managedScope);
  await relay('active',approval);
  await ready('withdrawn');
  await storeLinks(page,binding.site.origin);
  assert.equal(await page.isVisible('#trial'),false);
  assert.equal(await page.isVisible('#trial-result'),false);
  await click('#withdraw-actions summary');
  assert.ok((await page.textContent('#withdraw-command')).endsWith('--confirm-'+binding.site.id));
  await relay('withdrawn');
  await ready('reapproveIngress');
  await storeLinks(page);
  assert.ok(await page.isVisible('#withdraw-result'));
  assert.ok(!(await page.isVisible('#success')));
  await next('reapproveIngress');
  await ready('activate');
  const [second]=await Promise.all([page.waitForEvent('download'),click('#approval-link')]);
  const renewed=JSON.parse(readFileSync(await second.path(),'utf8'));
  assert.equal(renewed.body.generation,1);
  // A lost activation frame must not prevent registering a later withdrawal.
  assert.ok(await page.isVisible('#withdraw-actions'));
  assert.match(await page.textContent('#file-label'),/withdrawn/);
  await page.setInputFiles('#receipt',{name:'withdrawn.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(receipt(binding,'withdrawn',checks,renewed)))});
  await next('activate');
  await ready('reapproveIngress');
  assert.ok(await page.isVisible('#withdraw-result'));
});

test('恢复续验中的自动店铺，保留撤回收据导入且不允许直接重新批准',async t=>{
  const {center}=await import('./state.mjs');
  const {receipt}=await import('./proof.mjs');
  let saved,txt,binding,clock=Date.now()-8*86400000;
  const storage={close(){},load:()=>saved,save:data=>{saved=structuredClone(data)}};
  const checks=[{title:'预检',detail:'模拟',passed:true}];
  const flow=center({storage,now:()=>clock,lookup:()=>[[txt]],learn:()=>({ok:true,rules:checks}),
    build:b=>{binding=b;return Buffer.from('test')}});
  const step=(action,fields={})=>flow.apply({action,revision:flow.read().revision,...fields});
  txt=(await step('add',{mode:'server',name:'测试店',origin:'shop.merchant.cn'})).challenge.value;
  await step('verify');
  await step('build');
  await step('install',{receipt:JSON.stringify(receipt(binding,'ready',checks,null,clock))});
  for(const action of ['check','observe','approveIngress'])await step(action);
  clock=Date.now();
  await step('renew');
  await flow.close();
  const {page,next,ready,click}=await start(t,320,{storage},'verify');
  await click('#cancel-renew');
  await ready('withdrawn');
  assert.ok(!await page.isVisible('#approval-link')&&!await page.isVisible('#reapprove'));
  await page.setInputFiles('#receipt',{name:'withdrawn.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(receipt(binding,'withdrawn',checks)))});
  await next('withdrawn');
  await page.getByRole('heading',{name:'已撤回接流'}).waitFor();
  assert.ok(await page.isVisible('#renew')&&!await page.isVisible('#next'));
});

test('恢复旧版安装进度时仅显示原目录手动命令和文件导入',async t=>{
  const {center}=await import('./state.mjs');
  const {receipt}=await import('./proof.mjs');
  let saved,txt,binding;
  const storage={close(){},load:()=>saved,save:data=>{saved=structuredClone(data)}};
  const flow=center({storage,lookup:()=>[[txt]],build:b=>{binding=b;return Buffer.from('legacy')}});
  const step=(action,fields={})=>flow.apply({action,revision:flow.read().revision,...fields});
  txt=(await step('add',{mode:'server',name:'旧店',origin:'shop.merchant.cn'})).challenge.value;
  await step('verify');
  await step('build');
  await flow.close();
  saved.current.kit.guided=false;
  const {page,next,ready}=await start(t,320,{storage},'install');
  assert.ok(await page.isVisible('#legacy-kit'));
  assert.ok(await page.isVisible('#inspect-command'));
  assert.equal(await page.textContent('#doctor-command'),'');
  assert.doesNotMatch(await page.innerText('#wizard'),/ready\.json|doctor|SSH/);
  const checks=[{title:'旧版',detail:'模拟安装',passed:true}];
  await page.setInputFiles('#receipt',{name:'receipt.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(receipt(binding,'install',checks)))});
  for(const action of ['install','check','observe','approve'])await next(action);
  await ready('activate');
  await page.reload();
  await ready('activate');
  assert.equal(await page.textContent('#verify-command'),'sudo /opt/revive/node connect.mjs verify');
  assert.equal(await page.textContent('#relay-command'),'');
  assert.ok(!await page.isVisible('#relay'));
  assert.ok(!await page.isVisible('#deploy-actions'));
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
  assert.equal(await page.isVisible('#trial'),false);
  assert.equal(await page.isVisible('#trial-result'),false);
  await storeLinks(page,binding.site.origin);
});
