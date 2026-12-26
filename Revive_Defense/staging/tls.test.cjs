const test=require('node:test');
const assert=require('node:assert/strict');
const {mkdtempSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createLab}=require('./tls-lab.cjs');

for(const ipv4 of [false,true])test('本机 TLS · '+(ipv4?'固定 IPv4':'域名')+' · Edge 真实会话跨页面授权、脱敏记录和注销',async t=>{
  const lab=await createLab({ipv4});
  t.after(lab.close);
  const {owner,shopPage,consolePage:page}=await lab.startBrowser(true);
  assert.equal(new URL(page.url()).origin,lab.origin);
  if(ipv4)assert.equal(lab.origin,'https://192.0.2.20');
  assert.ok(await page.evaluate(()=>window.isSecureContext));
  const cookies=await owner.cookies(lab.origin);
  assert.equal(cookies.length,1);
  const {name,secure,httpOnly,sameSite,path,domain}=cookies[0];
  assert.deepEqual({name,secure,httpOnly,sameSite,path,domain},
    {name:'__Host-revive',secure:true,httpOnly:true,sameSite:'Strict',path:'/',domain:ipv4?'192.0.2.20':'revive.example.test'});
  assert.equal(await page.evaluate(()=>document.cookie),'');
  assert.equal(await page.locator('#request').textContent(),'0');
  const status=await page.evaluate(async()=>(await fetch('/api/revive/state?hours=12')).status);
  assert.equal(status,400);
  await page.getByText('HTTP 400').waitFor();
  assert.equal(await page.locator('#request').textContent(),'1');
  await page.getByRole('button',{name:'近 6 小时'}).click();
  await page.getByText('HTTP 400').waitFor();
  if(process.env.REVIVE_TLS_SHOTS==='1'){
    const dir=mkdtempSync(join(tmpdir(),'revive-tls-shots-'));
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:940});
      await page.screenshot({path:join(dir,width+'.png'),fullPage:true});
    }
    console.log('本地验证截图',dir);
  }
  await shopPage.click('[data-a=logout]');
  await shopPage.waitForSelector('#login');
  assert.equal((await owner.cookies(lab.origin)).length,0);
  await page.locator('#refresh').click();
  await page.getByText('店主登录已失效').waitFor();
  assert.equal(await page.locator('[data-event]').count(),0);
  assert.equal(await page.evaluate(async()=>(await fetch('/api/revive/defense')).status),401);
});
