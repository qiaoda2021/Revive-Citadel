import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { verifyBundle } from './pack.mjs';

const usage = [
  '使用 Node.js 24 运行 node Revive_Defense/site/start.mjs，选择以下命令',
  '  trial                        本机演练并查看控制台',
  '  check                        运行演练后退出',
  '  preflight <清单> <源站端口>    核验清单内的公开页面',
  '  key <新文件>                 生成供 HTTPS 前置与代理共用的私密配置',
  '  serve <清单> <源站端口> <入口端口> <控制台端口> <私密配置>'
].join('\n');

function read(file, secret = false) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > (secret ? 128 : 65536) ||
      (secret && process.platform !== 'win32' && (stat.mode & 0o077))) throw Error();
  return readFileSync(file, 'utf8');
}

function port(value) {
  if (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > 65535) throw Error();
  return Number(value);
}

async function main([command, ...args]) {
  if (!process.version.startsWith('v24.')) throw Error();
  process.umask(0o077);
  try {
    verifyBundle();
  } catch {
    console.error('站点包不完整或版本不符。请从可信来源重新解压到新目录。');
    process.exitCode = 1;
    return;
  }
  const {startSite} = await import('./server.mjs');
  const {preflight,startTrial} = await import('./trial.mjs');
  const trial = ['trial','open','check'].includes(command);
  const count = trial ? 0 : {key:1, preflight:2, serve:5}[command];
  if (args.length !== count) return help();
  if (command === 'key') {
    const key = randomBytes(32).toString('base64url');
    writeFileSync(args[0], 'proxy_set_header X-Revive-Proxy ' + key + ';\n',
      {flag:'wx', mode:0o600, flush:true});
    console.log('已生成前置密钥文件。仅授权给管理员、前置服务和代理读取，请勿放在网站目录。');
    return;
  }
  let app;
  if (trial) {
    app = await startTrial();
    console.log('本机隔离演练通过。原页面交付，未列入清单的请求被拒绝，改写的响应被拦截，恢复原文件后再次通过。');
    if (command === 'check') return app.close();
  } else {
    const manifest = JSON.parse(read(args[0]));
    const upstreamPort = port(args[1]);
    if (command === 'preflight') {
      const {checked, failures} = await preflight(manifest, upstreamPort);
      for (const item of failures) console.error('  ' + item.path + '  HTTP ' + item.status);
      console.log('本机核对 ' + checked + ' 条公开路径，未通过 ' + failures.length + ' 条。未修改网站入口。');
      if (failures.length) process.exitCode = 1;
      return;
    }
    const secret = /^proxy_set_header X-Revive-Proxy ([\w-]{43});\r?\n$/.exec(read(args[4], true));
    if (!secret || !process.stdout.isTTY) throw Error();
    app = await startSite({manifest, upstreamPort, port:port(args[2]), consolePort:port(args[3]), proxySecret:secret[1]});
    console.log('已启动本机站点代理 127.0.0.1:' + app.port + '。尚需由管理员核对 HTTPS 入口是否指向代理。');
  }
  const url = 'http://127.0.0.1:' + app.consolePort + '/revive';
  console.log('店主控制台  ' + url);
  console.log('访问码仅限本人使用，请勿分享、截图或放进网址。');
  console.log(app.accessCode);
  console.log('关闭网页不影响代理。按 Ctrl+C 停止，已接入的网站须先恢复原入口。');
  if (command === 'open' && process.platform === 'win32') {
    const browser = spawn(join(process.env.SystemRoot,'explorer.exe'), [url],
      {stdio:'ignore',detached:true,windowsHide:true});
    browser.on('error', () => console.log('请在浏览器中打开上方本机地址。'));
    browser.unref();
  }
  let terminal;
  async function stop() {
    terminal?.close();
    await app.close();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  if (trial && process.stdin.isTTY) {
    console.log('按回车可再演练一次，控制台会自动更新。');
    terminal = createInterface({input:process.stdin, output:process.stdout});
    terminal.once('SIGINT', stop);
    let running = false;
    terminal.on('line', async () => {
      if (running) return;
      running = true;
      try {
        await app.exercise();
        console.log('本轮演练通过，新增两次校验通过和两次防护拦截。');
      } catch {
        console.error('本轮未通过，请稍后再试或重新启动。');
      } finally {
        running = false;
      }
    });
  }
}

function help() {
  console.error(usage);
  process.exitCode = 1;
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch(() => {
    console.error('未完成。请检查 Node 24、静态站清单、端口与密钥文件权限。启动代理需使用私密交互终端。');
    help();
  });
}
