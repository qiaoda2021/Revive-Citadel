// Build only the reviewed single-site runtime. The store's server.mjs and
// settings.mjs are loaded from its own working directory, never bundled here.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isolated, verify } from '../staging/run.mjs';

const root = resolve(import.meta.dirname, '../..');
const windows = process.platform === 'win32';
const digest = data => createHash('sha256').update(data).digest('hex');
const files = [
  'advisor/index.mjs', 'console/app.css', 'console/app.js', 'console/index.html',
  'control.mjs', 'defend.mjs', 'egress.mjs', 'history.mjs', 'onboarding/profile.mjs',
  'policy.mjs', 'runtime/checkpoint.py', 'runtime/pipe.mjs', 'runtime/review.mjs',
  'runtime/start.mjs', 'standalone/agent.mjs', 'standalone/https-origin.mjs'
];

function destination(args) {
  const [name] = args;
  if (args.length !== 1 || !isAbsolute(name) || !name.endsWith('.tgz') ||
      (windows && (!/^[a-z]:[\\/]/i.test(name) || name.slice(2).includes(':'))))
    throw Error('请指定一个尚不存在的本机 .tgz 文件绝对路径。');
  const output = resolve(name);
  let parent = parse(output).root;
  for (const component of dirname(output).slice(parent.length).split(sep).filter(Boolean)) {
    parent = join(parent, component);
    const info = lstatSync(parent);
    if (!info.isDirectory() || info.isSymbolicLink()) throw Error('输出目录无效或含链接。');
  }
  if (lstatSync(output, { throwIfNoEntry: false })) throw Error('输出路径已存在。');
  return output;
}

function select() {
  const candidate = verify(root, true);
  const selected = new Map();
  for (const name of files) {
    let bytes = candidate.get('Revive_Defense/' + name);
    if (!bytes) throw Error('候选清单缺少 ' + name);
    if (name === 'console/index.html') {
      const html = bytes.toString('utf8');
      for (const ext of ['css', 'js']) {
        if (!html.includes('"/revive/app.' + ext + '"')) throw Error('控制台资源引用发生变化。');
      }
      bytes = Buffer.from(html.replaceAll('"/revive/app.', '"/revive/security/app.'));
    }
    selected.set(name, bytes);
  }
  const sums = Array.from(selected, ([name, bytes]) => digest(bytes) + '  ' + name + '\n').join('');
  selected.set('SHA256SUMS', Buffer.from(sums));
  return selected;
}

function archive(dir, selected) {
  // Normalize owner, timestamp and mode. Use only the verified bytes and
  // explicit filenames, without walking or reopening the project tree.
  const staged = [];
  try {
    for (const [name, bytes] of selected) {
      const path = join(dir, name);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
      staged.push(path);
      utimesSync(path, 0, 0);
      chmodSync(path, 0o444);
    }
    const tar = windows ? join(process.env.SystemRoot, 'System32/tar.exe') : '/usr/bin/tar';
    const owner = windows ? ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root']
      : ['--owner=0', '--group=0'];
    const contents = execFileSync(tar, ['-cf', '-', '--format=ustar', ...owner, '--', ...selected.keys()], {
      cwd: dir, windowsHide: true, timeout: 15000, maxBuffer: 2 ** 20,
      env: windows ? { SystemRoot: process.env.SystemRoot } : { PATH: '/usr/bin:/bin' }
    });
    return gzipSync(contents);
  } finally {
    if (windows) for (const path of staged) chmodSync(path, 0o600);
  }
}

function main(args) {
  const output = destination(args);
  const selected = select();
  const bytes = isolated(dir => archive(dir, selected));
  writeFileSync(output, bytes, { flag: 'wx', mode: 0o600 });
  console.log(selected.size, 'files, SHA256', digest(bytes));
}

if (import.meta.main) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error('打包失败。' + (error.code || error.message));
    process.exitCode = 1;
  }
}
