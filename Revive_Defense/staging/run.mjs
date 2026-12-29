import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse, resolve, sep } from 'node:path';
import baseline from './baseline.json' with { type: 'json' };
import updates from './candidate.json' with { type: 'json' };

const windows = process.platform === 'win32';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const oldPin = '867bbcc3a03bddbb9b2e6397de20e4fd20616e7e364c167ea28a7335f5ba62ee';
const newPin = 'fbde3d812f186ed28a673002e81f33fd0e482ea057d4ccc6a6513851ac1fe90d';
if (sha(JSON.stringify(baseline)) !== oldPin) throw Error('基线清单已变更');
const candidate = { ...baseline, ...updates };
if (sha(JSON.stringify(candidate)) !== newPin) throw Error('候选清单已变更');

// Never walk the input tree or execute anything at the source location.
function localDirectory(path) {
  const full = resolve(path);
  let here = parse(full).root;
  if (windows && !/^[a-z]:\\$/i.test(here)) throw Error('仅允许本地盘符');
  for (const name of full.slice(here.length).split(sep).filter(Boolean)) {
    here = join(here, name);
    const stat = lstatSync(here);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('目录无效或含链接');
  }
  return full;
}

export function verify(source, useCandidate = false) {
  const manifest = useCandidate ? candidate : baseline;
  const root = localDirectory(source);
  const input = new Map();
  for (const name of Object.keys(manifest)) {
    const path = join(root, name);
    try {
      localDirectory(dirname(path));
      const stat = lstatSync(path);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 2 ** 20) throw Error();
      const bytes = readFileSync(path);
      if (sha(bytes) !== manifest[name]) throw Error();
      input.set(name, bytes); // copy these exact bytes, never reopen the source
    } catch {
      throw Error('基线缺失、非普通单文件或摘要不符 ' + name);
    }
  }
  return input;
}

function privateDirectory() {
  if (!windows) {
    if (process.platform !== 'linux' || process.getuid() === 0 || process.geteuid() !== process.getuid())
      throw Error('仅支持 Windows 或非特权 Linux 账号');
    const dir = mkdtempSync(join(localDirectory('/tmp'), 'revive-'));
    const stat = lstatSync(dir);
    if (stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700)
      throw Error('临时目录属主或权限异常');
    return dir;
  }
  // Node mode bits do not enforce privacy on Windows. Create with a protected
  // DACL from the start, then verify that only the current SID is granted access.
  const dir = join(localDirectory(tmpdir()), 'revive-' + randomUUID());
  const root = process.env.SystemRoot;
  const result = spawnSync(join(root, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference='Stop'
      $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
      $acl=[Security.AccessControl.DirectorySecurity]::new()
      $acl.SetAccessRuleProtection($true,$false)
      $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
      if ([IO.Directory]::Exists($env:DEST)) {exit 1}
      $d=[IO.Directory]::CreateDirectory($env:DEST,$acl)
      $actual=$d.GetAccessControl()
      $rules=$actual.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
      if (!$actual.AreAccessRulesProtected -or $rules.Count -ne 1 -or
          $rules[0].IdentityReference -ne $sid -or $rules[0].AccessControlType -ne 'Allow') {exit 1}
    `], { env: { SystemRoot: root, DEST: dir }, windowsHide: true, timeout: 15000 });
  if (result.status !== 0) throw Error('无法创建并核验 Windows 私有目录');
  return localDirectory(dir);
}

export function isolated(fn) {
  const dir = privateDirectory();
  try {
    return fn(dir);
  } finally {
    // Synchronous runner. Only this freshly created directory can be removed.
    rmSync(dir, { recursive: true, maxRetries: 4 });
  }
}

export function copyBaseline(input, dir, useCandidate = false) {
  for (const name of Object.keys(useCandidate ? candidate : baseline)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    writeFileSync(target, input.get(name), { flag: 'wx', mode: 0o600 });
  }
  verify(dir, useCandidate);
}

function runTests(dir, paths, expected, skipped) {
  const env = { TMPDIR: dir, TEMP: dir, TMP: dir, HOME: dir };
  if (windows) Object.assign(env, { SystemRoot: process.env.SystemRoot, USERPROFILE: dir });
  const result = spawnSync(process.execPath, [
    '--test', '--test-reporter=tap', '--test-concurrency=1', ...paths
  ], { cwd: dir, env, windowsHide: true, encoding: 'utf8', timeout: 120000 });
  const tap = result.stdout ?? '';
  const count = key => Number(tap.match(new RegExp('^# ' + key + ' ([0-9]+)$', 'm'))?.[1]);
  // Do not echo assertion payloads, headers, raw output or stack traces.
  if (result.status !== 0 || count('tests') !== expected || count('pass') !== expected - skipped ||
      count('skipped') !== skipped || count('fail') !== 0) {
    const failed = tap.match(/^not ok (\d+)/m)?.[1] ?? '启动或计数异常';
    const stage = [...tap.matchAll(/^# stage=(baseline|compare|write|offline|rollback)$/gm)].at(-1);
    throw Error('临时副本测试未通过，序号 ' + failed + (stage ? '，阶段 ' + stage[1] : ''));
  }
  console.log('通过 ' + count('pass') + '，跳过 ' + skipped + '，失败 0');
}

function main([mode, ...args]) {
  const useCandidate = args[0] === '--candidate';
  if (useCandidate) args.shift();
  const [source = resolve(import.meta.dirname, '../..'), ...extra] = args;
  if (!['preflight', 'rehearse'].includes(mode) || extra.length)
    throw Error('用法 node run.mjs preflight|rehearse [--candidate] [本机快照根目录]');
  if (Number(process.versions.node.split('.')[0]) !== 24 ||
      process.getBuiltinModule('node:sqlite')?.DatabaseSync === undefined)
    throw Error('需要 Node 24 和内置 SQLite');
  if (!windows) process.umask(0o077);
  console.log(process.platform, process.version, mode);
  const input = verify(source, useCandidate);
  const files = [...input.keys()];
  const tests = files.filter(path => path.endsWith('.test.mjs'));
  const pin = useCandidate ? newPin : oldPin;
  isolated(dir => {
    copyBaseline(input, dir, useCandidate);
    console.log('私有目录与 ' + files.length + ' 个白名单文件复核通过，清单 SHA256 ' + pin);
    if (mode === 'rehearse') {
      console.log(useCandidate ? '双进程候选版与受信代理头模拟' : '原防护与双进程基线');
      runTests(dir, tests, useCandidate ? 57 : 48, windows ? 1 : 0);
      writeFileSync(join(dir, 'drill.mjs'), readFileSync(new URL('./drill.mjs', import.meta.url)),
        { flag: 'wx', mode: 0o600 });
      console.log('原防护 → 独立代理 → 原防护，核对只读结果、断连、写入次数和事件');
      runTests(dir, ['drill.mjs'], 1, 0);
    }
  });
  console.log('临时副本已清理。' + (mode === 'preflight' ? '仅预检，未运行服务。' :
    windows ? 'Linux 控制通道及系统隔离未验证。' : '已测 Linux 控制通道，服务账号隔离仍待验收。'));
}

if (import.meta.main) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error('停止验收。' + (error.code || error.message));
    process.exitCode = 1;
  }
}
