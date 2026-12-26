import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendFileSync, existsSync, linkSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { copyBaseline, isolated, verify } from './run.mjs';

if (process.argv.length !== 3) throw Error('用法 node selftest.mjs 本机基线根目录');
const input = verify(process.argv[2]);
const name = 'Revive_Defense/standalone/agent.mjs';

test('排除未列入清单的文件，重复复制拒绝覆盖', () => isolated(dir => {
  const source = join(dir, 'source'), copy = join(dir, 'copy');
  copyBaseline(input, source);
  const extra = ['store.sqlite', 'events.sqlite-wal', 'access.log', 'setup.key', '.env',
    'Revive_Defense/standalone/extra.test.mjs'];
  for (const path of extra) writeFileSync(join(source, path), 'dummy', { flag: 'wx' });
  const selected = verify(source);
  assert.equal(selected.size, 27);
  copyBaseline(selected, copy);
  for (const path of extra) assert.equal(existsSync(join(copy, path)), false);
  assert.throws(() => copyBaseline(selected, copy), { code: 'EEXIST' });
  assert.deepEqual(readFileSync(join(copy, name)), input.get(name));
}));

test('篡改、缺失、硬链接和目录链接均拒绝，已校验的副本不受后续源文件变化影响', () => isolated(dir => {
  const path = join(dir, name);
  copyBaseline(input, dir);
  const verified = verify(dir);
  appendFileSync(path, ' ');
  assert.throws(() => verify(dir), /agent\.mjs/);
  copyBaseline(verified, join(dir, 'copy'));
  unlinkSync(path);
  assert.throws(() => verify(dir), /agent\.mjs/);
  linkSync(join(dir, 'copy', name), path);
  assert.throws(() => verify(dir), /agent\.mjs/);
  const root = join(dir, 'linked');
  mkdirSync(root);
  symlinkSync(join(dir, 'Citadel_Workbench'), join(root, 'Citadel_Workbench'),
    process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => verify(root), /Citadel_Workbench/);
}));

test('中断演练也清理本次目录', () => {
  let created;
  assert.throws(() => isolated(dir => {
    created = dir;
    writeFileSync(join(dir, 'dummy'), 'dummy', { flag: 'wx' });
    throw Error('演练终止');
  }), /演练终止/);
  assert.equal(existsSync(created), false);
});
