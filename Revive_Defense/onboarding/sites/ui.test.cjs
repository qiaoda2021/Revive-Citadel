'use strict';
// Manual browser regression, with the same Playwright + Edge setup as center/ui.test.cjs.
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');
const node=require('./samples/node.json');
const pages=require('./samples/pages.json');

async function launch(t,width,options,action='add'){
  const {startCenter}=await import('../center/server.mjs');
  const app=await startCenter(options);
  t.after(()=>app.close());
  const browser=await chromium.launch({channel:'msedge',headless:true});
  t.after(()=>browser.close());
  const mobile=width<500;
  const page=await browser.newPage({viewport:{width,height:mobile?844:1000},isMobile:mobile,hasTouch:mobile});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===app.origin||url.protocol==='blob:')return route.continue();
    errors.push('页面不应访问外站');
    return route.abort();
  });
  t.after(()=>assert.deepEqual(errors,[]));
  const el=key=>page.locator('#sites-'+key);
  const click=key=>mobile?el(key).tap():el(key).click();
  const shows=(key,hasText)=>el(key).filter({hasText}).waitFor();
  const fits=async()=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(await el('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth));
  };
  const wizard=page.locator('#next[data-action="'+action+'"]:enabled');
  await page.goto(app.url);
  await wizard.waitFor();
  assert.equal(page.url(),app.origin+'/');
  return {page,el,click,shows,fits,wizard,mobile};
}

test('已保存的店铺可直接演练通用清单，不重置、写档或改变原步骤',async t=>{
  const {center}=await import('../center/state.mjs');
  let saved,writes=0;
  const storage={
    close(){},load:()=>structuredClone(saved),
    save(data){writes++;saved=structuredClone(data)}
  };
  const flow=center({storage});
  await flow.apply({action:'add',revision:flow.read().revision,mode:'server',name:'测试店',origin:'store.example.edu'});
  await flow.close();
  assert.equal(saved.current.step,2);
  const before=saved.current.revision;
  const lookup=async()=>[[saved.current.challenge.value]];
  const {page,el,click,shows,fits,wizard}=await launch(t,320,{storage,lookup},'verify');
  const challenge=page.locator('#challenge-value');
  const previous=await challenge.textContent();
  assert.ok(previous);
  assert.equal(await el('open').isVisible(),true);
  await click('open');
  await click('static');
  await shows('site',pages.site.id);
  await fits();
  await click('close');
  await wizard.waitFor();
  assert.ok(previous===await challenge.textContent());
  assert.equal(writes,1);
  assert.equal(saved.current.revision,before);
  // The original wizard can continue with its own simulated DNS response.
  await wizard.tap();
  await page.locator('#next[data-action="build"]:enabled').waitFor();
  assert.equal(saved.current.step,3);
  await click('open');
  await click('node');
  await shows('site',node.site.id);
  await click('close');
  assert.equal(writes,2);
});

for(const width of [1440,390,320]){
  test('通用网站接入：导入、角色演练、导出、复验、清屏 · '+width,async t=>{
    const {page,el,click,shows,fits,wizard,mobile}=await launch(t,width);
    const upload=(key,input)=>el(key).setInputFiles({name:'site.json',mimeType:'application/json',
      buffer:Buffer.from(typeof input==='string'?input:JSON.stringify(input))});
    const trial=async(role,route,expected)=>{
      await el('role').selectOption(role);
      await el('route').selectOption(route);
      assert.equal(await el('result').textContent(),'');
      await click('trial');
      await shows('result',expected);
    };
    await click('open');
    await click('static');
    await shows('site','atlas-pages');
    await shows('summary','30 项清单检查');
    assert.equal(await page.locator('#sites-rules .pass').count(),4);
    await trial('guest','GET /about.html',/^允许/);
    const older=structuredClone(pages);
    older.routes[1].sha256='e'.repeat(64);
    await upload('baseline',older);
    await shows('changes',older.routes[1].sha256);
    await shows('changes',pages.routes[1].sha256);
    await fits();

    await click('node');
    await shows('site',node.site.origin);
    await shows('summary','50 项清单检查');
    assert.equal(await el('changes').textContent(),'');
    await trial('guest','POST /publish',/^拒绝/);
    await trial('owner','POST /publish',/^允许/);
    await trial('owner','POST /orders',/^拒绝/);
    await trial('member','POST /publish',/^拒绝/);
    await fits();
    if(process.env.REVIVE_SITES_PROOF){
      if(mobile)await page.locator('.sites-exercise').evaluate(e=>e.scrollIntoView({block:'center'}));
      else await el('dialog').evaluate(d=>d.scrollTop=0);
      await page.screenshot({animations:'disabled',
        path:join(process.env.REVIVE_SITES_PROOF,'sites-'+width+'-'+process.pid+'.png')});
    }
    const [download]=await Promise.all([page.waitForEvent('download'),click('download')]);
    assert.equal(download.suggestedFilename(),'revive-atlas-node.json');
    const saved=JSON.parse(readFileSync(await download.path(),'utf8'));
    assert.deepEqual(saved,node);

    await upload('file',saved);
    await shows('summary','本机导入');
    const previous=structuredClone(node);
    previous.routes.find(r=>r.path==='/publish').access='member';
    await upload('baseline',previous);
    await shows('changes',/POST \/publish.*原来：仅会员.*现在：仅站主/);
    await upload('baseline',pages);
    await shows('error','只能比较');
    assert.equal(await el('changes').textContent(),'');
    await upload('baseline',saved);
    await shows('changes','未发现变化');
    assert.equal(await el('error').isVisible(),false);
    for(const [input,reason] of [['{','文件格式'],[' '.repeat(22529),'22 KiB'],
      [{...node,site:{...node.site,origin:'https://node.example.test/private'}},'HTTPS']]){
      await upload('file',input);
      await shows('error',reason);
      assert.equal(await el('detail').isVisible(),false);
      assert.equal(await el('manifest').textContent(),'');
    }
    await upload('file',pages);
    await shows('site',pages.site.origin);
    await click('close');
    await wizard.waitFor();
    assert.equal(await el('manifest').textContent(),'');
    await click('open');
    await el('intro').waitFor();
    await page.keyboard.press('Escape');
    await el('dialog').waitFor({state:'hidden'});
    await click('open');
    await click('node');
    await shows('site',node.site.id);
    await page.evaluate(()=>sessionStorage.clear());
    await click('trial');
    await el('dialog').waitFor({state:'hidden'});
    assert.equal(await el('manifest').textContent(),'');
    assert.equal(await page.locator('#wizard').isVisible(),false);
  });
}
