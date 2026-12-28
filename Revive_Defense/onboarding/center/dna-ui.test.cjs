'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {writeFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');

// Use a new in-memory center at every width. Only the local UI may issue requests.
for(const width of [1440,390,320])test('SiteDNA 档案 · 双店铺、编辑、复验、恢复及向导隔离 · '+width,async t=>{
  const {startCenter}=await import('./server.mjs');
  const app=await startCenter();
  t.after(()=>app.close());
  const browser=await chromium.launch({channel:'msedge',headless:true});
  t.after(()=>browser.close());
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height:mobile?844:950},hasTouch:mobile,isMobile:mobile});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().route('**/*',route=>{
    if(new URL(route.request().url()).origin===app.origin)return route.continue();
    errors.push('发起了外站请求');
    return route.abort();
  });
  const click=selector=>mobile?page.tap(selector):page.click(selector);
  const request=async(action,run)=>{
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===app.origin+'/api/dna'&&r.request().postDataJSON()?.action===action),
      run()
    ]);
    assert.equal(response.status(),200,action);
    return response.json();
  };
  const act=(action,selector)=>request(action,()=>click(selector));
  const layout=async label=>{
    const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
    assert.ok(fits,'页面横向溢出：'+width+' '+label);
  };
  const view=async(title,site)=>{
    await page.locator('#dna-version').filter({hasText:title}).waitFor();
    await page.locator('#dna-site').filter({hasText:site}).waitFor();
    await layout(title);
  };
  const confirm=async(version,site)=>{
    assert.equal(await page.isVisible('#dna-confirm:enabled'),false,'必须逐次确认');
    await click('#dna-ack');
    const {head,record}=await act('confirm','#dna-confirm');
    assert.equal(head,version);
    assert.equal(record.source.site.id,site);
    await view('当前版本 v'+version,site);
    return record;
  };
  const upload=text=>page.setInputFiles('#dna-file',{
    name:'profile.json',mimeType:'application/json',buffer:Buffer.from(text)
  });
  await page.goto(app.url);
  await page.waitForSelector('#next[data-action="add"]:enabled');
  assert.equal(page.url(),app.origin+'/');
  const {sites,samples}=await act('list','#dna-open');
  assert.deepEqual(sites,[]);
  const first='paper-crane',second='digital-books';
  const initial=await act('preview','#dna-sample-0');
  await view('候选版本 v1',first);
  assert.equal(initial.report.ok,true);
  const original=await confirm(1,first);
  const {report}=await act('retest','#dna-retest');
  assert.equal(report.ok,true);
  assert.ok(report.checks>0);
  await page.locator('#dna-report').filter({hasText:'复验通过'}).waitFor();

  // Editing after an acknowledgement must invalidate that acknowledgement.
  await act('preview','#dna-edit');
  await view('候选版本 v2',first);
  await page.fill('#dna-threshold','35');
  await act('preview','#dna-preview');
  await click('#dna-ack');
  await page.waitForSelector('#dna-confirm:enabled');
  const note='开学季促销前先请店主确认';
  await page.fill('#dna-note-priceGuard',note);
  assert.equal(await page.isVisible('#dna-confirm:enabled'),false);
  const retained=async()=>{
    await view('候选版本 v2',first);
    assert.equal(await page.inputValue('#dna-note-priceGuard'),note);
    assert.equal(await page.inputValue('#dna-threshold'),'35');
    assert.equal(await page.isChecked('#dna-ack'),false);
    assert.ok(await page.isDisabled('#dna-confirm'));
  };
  await act('list','#dna-refresh');
  await retained();
  await act('preview','#dna-preview');
  await click('#dna-ack:enabled');
  await page.waitForSelector('#dna-confirm:enabled');
  for(const content of ['{','{}']){
    await upload(content);
    await page.waitForSelector('#dna-error');
    await retained();
  }
  const invalidOther=structuredClone(samples[1]);
  invalidOther.entities.orders=invalidOther.entities.orders.filter(field=>field!=='uid');
  await request('preview',()=>upload(JSON.stringify(invalidOther)));
  await page.locator('#dna-error').filter({hasText:'未通过隔离验证'}).waitFor();
  await retained();
  const amended=await act('preview','#dna-preview');
  assert.equal(amended.report.ok,true);
  assert.equal(amended.source.settings.maxPriceDrop,35);
  await page.locator('#dna-changes').filter({hasText:note}).waitFor();
  await layout('编辑后的差异');
  if(process.env.REVIVE_DNA_PROOF){
    const image=await page.screenshot({fullPage:true,animations:'disabled'});
    writeFileSync(join(process.env.REVIVE_DNA_PROOF,'dna-'+width+'-'+process.pid+'.png'),image,{flag:'wx'});
  }
  const edited=await confirm(2,first);
  assert.equal(edited.rules.find(rule=>rule.id==='priceGuard').note,note);

  await act('preview','#dna-sample-1');
  await view('候选版本 v1',second);
  const other=await confirm(1,second);
  assert.notDeepEqual(other.source.entities,original.source.entities);
  assert.ok(!other.rules.some(rule=>rule.note===note));
  assert.ok(!(await page.innerText('#dna-workspace')).includes(note));

  // A syntactically valid declaration without an order owner must not be confirmed.
  const unsafe=structuredClone(samples[1]);
  unsafe.entities.orders=unsafe.entities.orders.filter(field=>field!=='uid');
  const failed=await request('preview',()=>upload(JSON.stringify(unsafe)));
  assert.equal(failed.report.ok,false);
  await view('候选版本 v2',second);
  assert.equal(await page.isVisible('#dna-confirm:enabled'),false);
  await upload('{');
  await page.waitForSelector('#dna-error');
  assert.equal(await page.isVisible('#dna-confirm:enabled'),false);
  await page.reload();
  const saved=await act('list','#dna-open');
  assert.deepEqual(Object.fromEntries(saved.sites.map(s=>[s.site.id,s.version])),{[first]:2,[second]:1});
  const current=await act('read','#dna-sites button[data-site="paper-crane"]');
  assert.deepEqual(current.record,edited);
  await view('当前版本 v2',first);
  await act('read','#dna-history button[data-version="1"]');
  await view('历史版本 v1',first);
  const restoring=await act('previewRestore','#dna-restore');
  assert.equal(restoring.report.ok,true);
  await view('候选版本 v3',first);
  const restored=await confirm(3,first);
  assert.equal(restored.restoredFrom,1);
  assert.deepEqual(restored.rules,original.rules);
  assert.deepEqual(restored.source,original.source);
  const unchanged=await act('read','#dna-sites button[data-site="digital-books"]');
  assert.deepEqual(unchanged.record,other);
  await view('当前版本 v1',second);

  await click('#dna-back');
  for(const action of ['add','verify','install','check'])await click('#next[data-action="'+action+'"]:enabled');
  const observe='#next[data-action="observe"]:enabled';
  await page.waitForSelector(observe);
  await click('#dna-shortcut');
  await page.waitForSelector('#dna-workspace');
  await click('#dna-back');
  await click(observe);
  await page.waitForSelector('#next[data-action="approve"]:enabled');
  assert.equal(await page.locator('#rules .pass').count(),5);
  await layout('原接入向导');
  await page.evaluate(()=>sessionStorage.clear());
  await page.reload();
  await page.locator('#gate-title').filter({hasText:'请从启动器'}).waitFor();
  assert.equal(await page.isVisible('#dna-open'),false);
  assert.equal(await page.isVisible('#dna-workspace'),false);
  assert.deepEqual(errors,[]);
});

test('两个标签页修改同一站点，拒绝旧草稿，重读历史不会倒退导入基线',async t=>{
  const {startCenter}=await import('./server.mjs');
  const app=await startCenter();
  t.after(()=>app.close());
  const browser=await chromium.launch({channel:'msedge',headless:true});
  t.after(()=>browser.close());
  const a=await browser.newPage();
  a.context().setDefaultTimeout(12000);
  const site='#dna-sites button[data-site="paper-crane"]';
  const view=(tab,label)=>tab.locator('#dna-version').filter({hasText:label}).waitFor();
  const save=async tab=>{
    await tab.click('#dna-ack:enabled');
    await tab.click('#dna-confirm:enabled');
  };
  const change=async(tab,value)=>{
    await tab.click('#dna-edit');
    await tab.fill('#dna-threshold',value);
    await tab.click('#dna-preview');
    await tab.waitForSelector('#dna-ack:enabled');
  };
  await a.goto(app.url);
  await a.click('#dna-open');
  await a.click('#dna-sample-0:enabled');
  await save(a);
  await view(a,'当前版本 v1');
  await change(a,'33');
  const [b]=await Promise.all([a.waitForEvent('popup'),a.evaluate(()=>{window.open('/','_blank')})]);
  await b.click('#dna-open');
  await b.click(site);
  await change(b,'29');
  await save(b);
  await view(b,'当前版本 v2');
  await save(a);
  await a.locator('#dna-error').filter({hasText:'版本已变化'}).waitFor();
  await a.click('#dna-refresh');
  await a.locator(site).filter({hasText:'v2'}).waitFor();
  assert.equal(await a.inputValue('#dna-threshold'),'33');
  assert.ok(await a.isDisabled('#dna-confirm'));
  await a.click('#dna-preview');
  await a.locator('#dna-error').filter({hasText:'版本已变化'}).waitFor();
  await a.click(site);
  await view(a,'当前版本 v2');
  assert.match(await a.innerText(site),/v2/);
  await a.click('#dna-history button[data-version="1"]');
  await view(a,'历史版本 v1');
  assert.match(await a.innerText(site),/v2/);
  await a.click('#dna-sample-0');
  await view(a,'候选版本 v3');
  assert.match(await a.innerText('#dna-changes'),/29%/);
  await save(a);
  await view(a,'当前版本 v3');
  await b.click('#dna-refresh');
  await view(b,'历史版本 v2');
  assert.ok(!await b.isVisible('#dna-edit')&&!await b.isVisible('#dna-history'));
  await b.click(site);
  await view(b,'当前版本 v3');
  assert.ok(await b.isVisible('#dna-edit')&&await b.isVisible('#dna-history'));
});
