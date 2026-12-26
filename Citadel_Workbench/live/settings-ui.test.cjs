const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {join}=require('node:path');

test('Edge · 店主 AI 配置、逐次复核及顾客隔离（模拟请求）',{timeout:30000},async t=>{
  const browser=await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const base='http://127.0.0.1/revive', errors=[], posts=[], checks=[];
  let user,reads=0;
  const started=Promise.withResolvers(),testing=Promise.withResolvers();
  const config={url:'https://api.deepseek.com/chat/completions',models:['deepseek-flash','deepseek-v4-pro'],
    model:'deepseek-flash',configured:false,enabled:false,revision:0,environment:false};
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=req.url();
    if(url===base)return route.fulfill({path:join(__dirname,'index.html')});
    if([base+'/app.js',base+'/app.css'].includes(url))return route.fulfill({path:join(__dirname,url.split('/').pop())});
    const reply=(json,status=200)=>route.fulfill({json,status});
    switch(url){
      case 'http://127.0.0.1/favicon.ico':return route.fulfill({status:204});
      case 'http://127.0.0.1/api/revive/session':return reply({user,ai:config.configured?config.enabled:config.environment});
      case 'http://127.0.0.1/api/revive/login':user={id:1,name:'店主',role:'owner'};return reply({});
      case 'http://127.0.0.1/api/revive/shop':return reply({products:[]});
      case 'http://127.0.0.1/api/revive/check':
        checks.push(req.postDataJSON().ai);
        return reply({engine:'模拟检查',level:'pass',findings:[]});
      case 'http://127.0.0.1/api/revive/ai-settings':{
        if(req.method()==='GET')return ++reads===1?reply({error:'读取失败'},400):reply(config);
        const data=req.postDataJSON();
        posts.push(data);
        if(data.revision!==config.revision)return reply({error:'配置已变更，请刷新'},409);
        if(data.action==='test'){
          if(data.key==='bad')return reply({error:'密钥无效'},400);
          started.resolve();
          await testing.promise;
          return reply({message:'连接正常'});
        }
        config.revision++;
        config.configured=data.action==='save';
        config.enabled=config.configured&&data.enabled;
        config.model=data.model;
        return reply({message:'已完成'});
      }
      default:errors.push(url);return route.abort();
    }
  });
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const fit=async()=>{
    const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('main,.card,fieldset,.actions,dialog[open],input[readonly]')]
      .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.tagName));
    assert.deepEqual(overflow,[],String(page.viewportSize().width));
  };
  await page.goto(base+'#settings');
  await page.fill('[name=name]','店主');
  await page.fill('[name=password]','local-test-password');
  await click('登录 Revive');
  await page.getByText('读取失败').waitFor();
  await click('重新加载');
  const key=page.locator('#ai-key'),enabled=page.locator('[name=enabled]');
  await key.waitFor();
  assert.equal(await key.getAttribute('type'),'password');
  assert.equal(await enabled.isChecked(),true);
  assert.equal(await page.inputValue('input[readonly]'),config.url);
  await page.selectOption('[name=model]',config.models[1]);
  await key.fill('bad');
  await click('测试连接');
  await page.getByText('密钥无效').waitFor();
  await key.fill('mock-key');
  await click('测试连接');
  await page.getByText('正在测试连接…').waitFor();
  assert.equal(await page.locator('[value=save]').isDisabled(),true);
  await started.promise;
  testing.resolve();
  await page.getByText('连接正常').waitFor();
  assert.equal(config.configured,false);
  assert.deepEqual(posts[1],{action:'test',model:config.models[1],key:'mock-key',enabled:true,revision:0});
  await click('保存配置');
  await page.locator('#ai-panel .active').waitFor();
  assert.equal(await key.inputValue(),'');
  assert.equal(await page.inputValue('[name=model]'),config.models[1]);
  assert.deepEqual(posts[2],{...posts[1],action:'save'});
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:840});
    await fit();
  }
  for(const path of ['check','send']){
    await page.click('main a[href="#'+path+'"]');
    const ai=page.locator('input[name=ai]');
    assert.equal(await ai.isChecked(),false);
    await ai.check();
    await page.fill('[name=text]','示例');
    await click('开始检查');
    await page.locator('#result .pass').waitFor();
    assert.equal(await ai.isChecked(),false);
    await page.click('main a[href="#settings"]');
    await key.waitFor();
  }
  assert.deepEqual(checks,[true,true]);
  await enabled.uncheck();
  await click('保存配置');
  await page.getByText('已停用').waitFor();
  assert.equal(posts.at(-1).key,'');
  assert.equal(await enabled.isChecked(),false);
  config.revision++;
  config.environment=true;
  await click('保存配置');
  await page.getByText('配置已变更，请刷新').waitFor();
  await click('刷新');
  await page.getByText(/删除配置后将恢复/).waitFor();
  await click('删除配置');
  await fit();
  await click('取消');
  assert.equal(config.configured,true);
  await key.fill('discard');
  await click('删除配置');
  await click('确认');
  await page.getByText('未配置',{exact:true}).waitFor();
  assert.equal(posts.at(-1).action,'remove');
  assert.equal(posts.at(-1).key,'');
  assert.equal(await key.inputValue(),'');
  const before=reads;
  user={id:2,role:'customer',name:'顾客'};
  await page.reload();
  await page.locator('aside a[href="#shop"].selected').waitFor({state:'attached'});
  assert.equal(await page.locator('a[href="#settings"],#ai-settings').count(),0);
  assert.equal(reads,before);
  assert.deepEqual(errors,[]);
});
