// A single local entry point for the source tree and the portable build.
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';

function openBrowser(url){
  if(process.platform!=='win32')return;
  const browser=spawn(join(process.env.SystemRoot,'explorer.exe'),[url],
    {stdio:'ignore',detached:true,windowsHide:true});
  browser.on('error',()=>console.log('请在浏览器打开上方本机地址。'));
  browser.unref();
}

async function main([mode='serve',...extra]){
  if(extra.length||!['serve','open','check','doctor'].includes(mode)){
    console.error('用法：node Revive_Defense/ready/start.mjs [serve|open|check|doctor]');
    process.exitCode=1;
    return;
  }
  if(mode==='doctor'){
    try{
      const {doctor}=await import('./doctor.mjs');
      if(!await doctor())process.exitCode=1;
    }catch{
      console.error('体检工具不可用。请检查 Node.js 24 并重新解压完整版本。');
      process.exitCode=1;
    }
    return;
  }
  if(!process.version.startsWith('v24.')||!process.getBuiltinModule('node:sqlite')?.DatabaseSync){
    console.error('需要附带的 Node.js 24 运行环境及 SQLite。');
    process.exitCode=1;
    return;
  }
  process.umask(0o077);
  console.log('Revive · 本机防护工作台\n正在检查版本和隔离副本…');
  const {verify}=await import('../staging/run.mjs');
  const files=verify(resolve(import.meta.dirname,'../..'),true);
  console.log('  ✓ 版本清单 · '+files.size+' 个文件');
  // A double click must catch a partial extraction too. Verify delivery
  // before importing the workspace, opening a socket or reserving a store.
  try{
    const {verifyDelivery}=await import('./pack.mjs');
    console.log('  ✓ '+verifyDelivery(files));
  }catch{
    console.error('发布文件核验失败。请先运行 Doctor.cmd 或 doctor，重新完整解压到新目录，不要删除店铺数据。');
    process.exitCode=1;
    return;
  }
  const {StartupError,openReady}=await import('./workspace.mjs');
  try{
    const {selfCheck}=await import('./check.mjs');
    const checks=await selfCheck();
    for(const title of checks)console.log('  ✓ '+title);
    if(mode==='check'){
      console.log('隔离自检完成。未读取店铺数据库、安装服务或访问外站。');
      return;
    }
    const app=await openReady();
    const url=app.base+'/revive';
    const stop=()=>app.close().catch(error=>{
      console.error(error instanceof StartupError?error.message:'停机异常，请核对本机数据和拦截记录。');
      process.exitCode=1;
    });
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
    console.log('\n标准防护已接入 · 仅限本机 · 按 Ctrl+C 停止\n'+url);
    if(app.auth.setupKey){
      if(!process.stdout.isTTY){
        await app.close();
        throw new StartupError('首次设置请在交互终端中打开，初始化码不会写入重定向日志。');
      }
      console.log('\n初次使用：复制下一行到页面的初始化码栏，再创建自己的店主账号。请勿分享或截图。');
      console.log(app.auth.setupKey);
    }
    if(mode==='open')openBrowser(url);
  }catch(error){
    if(!(error instanceof StartupError))throw error;
    console.error(error.message);
    process.exitCode=1;
  }
}

if(import.meta.main)main(process.argv.slice(2)).catch(error=>{
  if(error.code==='EADDRINUSE')console.error('本机监听端口不可用。请关闭重复实例后重试。');
  else if(error.code==='ENOSPC')console.error('磁盘空间不足。请检查用户目录所在磁盘。');
  else if(error.message?.startsWith('基线缺失'))console.error('版本清单核验失败。请重新完整解压，勿混用不同版本。');
  else console.error('未能启动。请使用普通用户，检查运行包完整性、本机账号的私有目录和权限；不要删除数据库。');
  process.exitCode=1;
});
