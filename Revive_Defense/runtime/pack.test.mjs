import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { copyBaseline, isolated, verify } from '../staging/run.mjs';

const root = resolve(import.meta.dirname, '../..');
const windows = process.platform === 'win32';
const tar = windows ? join(process.env.SystemRoot, 'System32/tar.exe') : '/usr/bin/tar';
const sha256sum = windows ? 'C:/Program Files/Git/usr/bin/sha256sum.exe' : '/usr/bin/sha256sum';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function subprocess(dir) {
  const env = { HOME: dir, TEMP: dir, TMP: dir, TMPDIR: dir };
  if (windows) Object.assign(env, { SystemRoot: process.env.SystemRoot, USERPROFILE: dir });
  else env.PATH = '/usr/bin:/bin';
  return { cwd: dir, env, windowsHide: true, timeout: 30000, encoding: 'utf8' };
}

function run(dir, args, source = root) {
  const cli = join(source, 'Revive_Defense/runtime/pack.mjs');
  return spawnSync(process.execPath, [cli, ...args], subprocess(dir));
}

// Derive the expected set independently from the reviewed module imports,
// including the store-only import('./review.mjs'). Do not execute start.mjs.
function dependencies(candidate) {
  const expected = new Set(['runtime/start.mjs']);
  for (const name of expected) {
    const text = candidate.get('Revive_Defense/' + name).toString();
    for (const [, specifier] of text.matchAll(/\b(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      if (specifier.startsWith('node:')) continue;
      assert.match(specifier, /^\.\.?\//);
      expected.add(posix.join(posix.dirname(name), specifier));
    }
  }
  assert.equal(expected.size, 12);
  assert.ok(expected.has('runtime/review.mjs'));
  return [...expected, 'runtime/checkpoint.py', 'console/index.html', 'console/app.css', 'console/app.js'].sort();
}

test('包仅含生产依赖、检查点、三项控制台资源及相对路径校验清单', () => isolated(dir => {
  const candidate = verify(root, true);
  const entries = dependencies(candidate);
  const output = join(dir, 'release bundle.tgz');
  const build = run(dir, [output]);
  assert.equal(build.status, 0, build.stderr);
  const input = readFileSync(output);
  assert.equal(build.stdout.trim(), '17 files, SHA256 ' + digest(input));
  const unpack = join(dir, 'unpacked');
  mkdirSync(unpack, { mode: 0o700 });
  const opts = { ...subprocess(unpack), input };
  const names = execFileSync(tar, ['-tzf', '-'], opts).trim().split(/\r?\n/);
  assert.deepEqual(names, [...entries, 'SHA256SUMS']);
  execFileSync(tar, ['-xzf', '-'], opts);
  let sums = '';
  for (const name of names) {
    const path = join(unpack, name);
    const stat = lstatSync(path);
    assert.ok(stat.isFile() && stat.nlink === 1);
    if (windows) chmodSync(path, 0o600);
    else assert.equal(stat.mode & 0o222, 0);
    if (name === 'SHA256SUMS') continue;
    const source = candidate.get('Revive_Defense/' + name);
    const expected = name === 'console/index.html'
      ? Buffer.from(source.toString().replaceAll('"/revive/app.', '"/revive/security/app.')) : source;
    const actual = readFileSync(path);
    assert.equal(digest(actual), digest(expected), name);
    sums += digest(actual) + '  ' + name + '\n';
  }
  assert.equal(readFileSync(join(unpack, 'SHA256SUMS'), 'utf8'), sums);
  if (existsSync(sha256sum))
    execFileSync(sha256sum, ['-c', 'SHA256SUMS'], subprocess(unpack));
  assert.deepEqual(verify(root, true), candidate);
  const repeated = join(dir, 'repeat.tgz');
  const again = run(dir, [repeated]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(digest(readFileSync(repeated)), digest(input));
}));

test('输出必须为未占用的绝对 .tgz 路径，拒绝链接目录、相对路径以及多余参数', () => isolated(dir => {
  const existing = join(dir, 'existing.tgz');
  writeFileSync(existing, 'preserve', { flag: 'wx' });
  const real = join(dir, 'target'), alias = join(dir, 'alias');
  mkdirSync(real, { mode: 0o700 });
  symlinkSync(real, alias, windows ? 'junction' : 'dir');
  for (const args of [[], ['relative.tgz'], [existing], [join(dir, 'wrong.tar.gz')],
    [join(dir, 'extra.tgz'), 'extra'], [join(alias, 'through-link.tgz')]]) {
    const result = run(dir, args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /打包失败/);
  }
  assert.equal(readFileSync(existing, 'utf8'), 'preserve');
  for (const name of ['relative.tgz', 'wrong.tar.gz', 'extra.tgz', 'target/through-link.tgz'])
    assert.equal(existsSync(join(dir, name)), false);
}));

test('副本的生产文件或不入包的商店文件摘要变化，均在写出前停止', () => isolated(dir => {
  const candidate = verify(root, true);
  copyBaseline(candidate, dir, true);
  for (const name of ['runtime/pack.mjs', 'staging/run.mjs', 'staging/baseline.json', 'staging/candidate.json']) {
    const target = join(dir, 'Revive_Defense', name);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    copyFileSync(join(root, 'Revive_Defense', name), target);
  }
  const output = join(dir, 'unverified.tgz');
  for (const name of ['Revive_Defense/runtime/checkpoint.py', 'Citadel_Workbench/live/settings.mjs']) {
    const path = join(dir, name);
    writeFileSync(path, 'altered in isolated test copy');
    const result = run(dir, [output], dir);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(name));
    assert.equal(existsSync(output), false);
    writeFileSync(path, candidate.get(name));
  }
}));
