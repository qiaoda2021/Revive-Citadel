import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, lstatSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { operate } from '../connect.mjs';
import { newBinding, approve as signApproval, managedScope } from '../proof.mjs';
import { workflow } from './install.mjs';
import { system, unitStatus, supportedUbuntu } from './system.mjs';

test('安装与预检仅支持隔离演练使用的 Ubuntu 24.04', () => {
  assert.equal(supportedUbuntu('VERSION_ID="24.04"\nID=ubuntu\n'), true);
  for (const release of ['ID=ubuntu', 'ID=ubuntu\nVERSION_ID="22.04"', 'ID=ubuntu\nVERSION_ID="24.10"',
    'ID=debian\nVERSION_ID="24.04"', 'ID=ubuntu\nVERSION_ID="24x04"'])
    assert.equal(supportedUbuntu(release), false);
});

const site = { id: 'rv-abcdef012345', origin: 'https://store.revive.example.edu' };
const kit = { site, source: '/root/kit/runtime' };
const approve = { ...kit, persist: true };
const root = '/opt/revive-sites/' + site.id;
const shop = '/opt/revive-shops/' + site.id;
const privateKey = '/etc/revive-shops/' + site.id + '/revive-ai';
const parent = '/etc/systemd/system/';
const store = 'revive-' + site.id + '-store.service';
const agent = 'revive-' + site.id + '-agent.service';
const wants = parent + 'multi-user.target.wants/';
const state = '/var/lib/revive-' + site.id;
const db = state + '-store/store.sqlite', history = state + '-agent/defense.sqlite';
const project = resolve(import.meta.dirname, '../../../..');
const digest = data => createHash('sha256').update(data).digest('hex');

// The test package uses real release bytes. All accounts, metadata, state,
// socket probes and systemd operations below are isolated synthetic fixtures.
const data = new Map();
let lines = '';
for (const name of [
  'advisor/index.mjs', 'console/app.css', 'console/app.js', 'console/index.html',
  'control.mjs', 'defend.mjs', 'egress.mjs', 'history.mjs', 'onboarding/profile.mjs',
  'policy.mjs', 'runtime/checkpoint.py', 'runtime/pipe.mjs', 'runtime/review.mjs',
  'runtime/start.mjs', 'standalone/agent.mjs', 'standalone/https-origin.mjs'
]) {
  let bytes = readFileSync(join(project, 'Revive_Defense', name));
  if (name === 'console/index.html')
    bytes = Buffer.from(bytes.toString().replaceAll('"/revive/app.', '"/revive/security/app.'));
  data.set(kit.source + '/' + name, bytes);
  lines += digest(bytes) + '  ' + name + '\n';
}
data.set(kit.source + '/SHA256SUMS', lines);
for (const name of ['app.css', 'app.js', 'index.html', 'auth.mjs', 'checks.mjs', 'guard.mjs',
  'server.mjs', 'settings.mjs', 'shop.mjs'])
  data.set(shop + '/' + name, readFileSync(join(project, 'Citadel_Workbench/live', name)));

function lab(t, requireMaintenance = async () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'revive-install-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = name => {
    const file = resolve(dir, '.' + name);
    assert.ok(name.startsWith('/') && file.startsWith(dir + sep));
    return file;
  };
  const meta = new Map(), links = new Map(), active = new Set(), log = [];
  let locked = false;
  const host = {
    platform() {},
    prerequisites() {},
    directoryLock(name) {
      assert.equal(name, '/opt');
      assert.ok(!locked);
      locked = true;
      return () => { locked = false; };
    },
    stat(name) {
      const stat = lstatSync(path(name), { throwIfNoEntry: false });
      if (!stat) return;
      return { uid: 0, gid: 0, mode: 0o755, nlink: 1, size: stat.size, ...meta.get(name),
        isFile: () => stat.isFile() && !links.has(name), isSymbolicLink: () => links.has(name),
        isDirectory: () => stat.isDirectory() && !links.has(name) };
    },
    read: name => readFileSync(path(name)),
    mkdir(name, mode) {
      mkdirSync(path(name));
      meta.set(name, { mode });
    },
    write(name, bytes, mode) {
      writeFileSync(path(name), bytes, { flag: 'wx' });
      meta.set(name, { mode });
    },
    replace(name, bytes) {
      assert.equal(name, root + '/credentials/approval-state');
      writeFileSync(path(name), bytes);
    },
    link(target, name) {
      host.write(name, target, 0o777);
      links.set(name, target);
    },
    readlink: name => links.get(name),
    remove(name) {
      unlinkSync(path(name));
      links.delete(name);
    },
    account(name) {
      const uid = { [site.id + '-store']: 1301, [site.id + '-agent']: 1302, 'www-data': 33 }[name];
      assert.ok(uid);
      return { uid, gid: uid };
    },
    offline(a, b, checkpoint) {
      assert.deepEqual([a, b, checkpoint], [dirnameUnix(db), dirnameUnix(history), kit.source + '/runtime/checkpoint.py']);
      log.push('offline');
    },
    async probe(ctx, front) {
      assert.deepEqual(ctx.site, site);
      assert.equal(front, host.read(root + '/credentials/front').toString());
      assert.equal(active.size, 2);
      log.push('probe');
    },
    verify(paths) {
      assert.deepEqual(paths, [store, agent].map(name => root + '/units/' + name));
      log.push('verify');
    },
    unit(name) {
      const present = Boolean(host.stat(parent + name));
      return { LoadState: present ? 'loaded' : 'not-found', FragmentPath: present ? parent + name : '',
        ActiveState: active.has(name) ? 'active' : 'inactive', MainPID: active.has(name) ? '1222' : '0',
        NeedDaemonReload: 'no', DropInPaths: '' };
    },
    reload() { log.push('reload'); },
    start(name) { active.add(name); log.push('start ' + name); },
    stop(name) { active.delete(name); log.push('stop ' + name); }
  };
  function put(name, bytes, uid = 0, mode = 0o644) {
    mkdirSync(dirname(path(name)), { recursive: true });
    host.write(name, bytes, mode);
    meta.set(name, { uid, gid: uid, mode });
  }
  for (const name of ['/opt/revive', '/run', wants]) mkdirSync(path(name), { recursive: true });
  for (const [name, bytes] of data) put(name, bytes);
  put(privateKey, Buffer.alloc(32), 0, 0o600);
  for (const [name, uid] of [[db, 1301], [history, 1302]]) {
    put(name, 'synthetic data', uid, 0o600);
    meta.set(dirnameUnix(name), { uid, gid: uid, mode: 0o700 });
  }
  t.after(() => assert.ok(!locked));
  const actions = workflow(host, target => {
    assert.equal(locked, true);
    return requireMaintenance(target);
  });
  return { ...actions, host, path, log, active, meta, links, put };
}

const dirnameUnix = name => name.slice(0, name.lastIndexOf('/'));
function passed(result) {
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(result.checks.length && result.checks.every(item => item.title && item.detail && item.passed));
}
function denied(result) {
  assert.equal(result.ok, false);
  assert.equal(result.checks.at(-1).passed, false);
  assert.doesNotMatch(JSON.stringify(result), /synthetic|private|sqlite|\/etc|\/root/i);
}

test('检查不安装，准备可重复且不修改旧店铺、凭据或系统服务', async t => {
  const { inspect, install, host, log } = lab(t);
  passed(await inspect(kit));
  assert.equal(host.stat(root), undefined);
  passed(await install(kit));
  const link = host.read(root + '/credentials/link').toString();
  const front = host.read(root + '/credentials/front').toString();
  assert.notEqual(front, link);
  assert.match(link, /^[\w-]{43}$/);
  assert.equal(host.stat(root + '/credentials/front').mode, 0o600);
  assert.equal(host.stat(root + '/credentials').mode, 0o700);
  assert.equal(host.stat(parent + agent), undefined);
  assert.equal(host.stat(parent + store), undefined);
  const report = await install(kit);
  passed(report);
  assert.equal(host.read(root + '/credentials/link').toString(), link);
  assert.equal(host.read(root + '/credentials/front').toString(), front);
  assert.equal(JSON.stringify(report).includes(front), false);
  assert.deepEqual(log, ['offline', 'offline', 'verify', 'offline', 'verify']);
  for (const [path, bytes] of data) assert.deepEqual(host.read(path), Buffer.from(bytes));
  assert.deepEqual(host.read(privateKey), Buffer.alloc(32));
  for (const name of [db, history]) assert.equal(host.read(name).toString(), 'synthetic data');
  denied(await inspect({ ...kit, active: true }));
});

test('模板限定运行账号、写锁、套接字目录与私有凭据，API 只加一项站点标识', async t => {
  const { install, host } = lab(t);
  passed(await install(kit));
  const config = host.read(root + '/nginx.conf').toString();
  const api = config.split('location ^~ /api/revive/ {')[1].split('location ~')[0];
  assert.ok(api.includes('add_header X-Revive-Site ' + site.id + ' always;'));
  assert.doesNotMatch(api, /add_header Cache-Control|proxy_pass https?:\/\/(?:localhost|127)/i);
  assert.match(api, /proxy_next_upstream off;/);
  assert.ok(api.includes('proxy_pass http://unix:/run/revive-' + site.id + '-entry/http.sock;'));
  assert.ok(config.includes('alias ' + root + '/console/;'));
  assert.equal(config.includes(host.read(root + '/credentials/front').toString()), false);
  const units = [store, agent].map(name => host.read(root + '/units/' + name).toString());
  assert.match(units[0], /LoadCredential=revive-ai:/);
  assert.doesNotMatch(units[0], /LoadCredential=front:/);
  assert.match(units[1], /LoadCredential=front:/);
  assert.doesNotMatch(units[1], /LoadCredential=revive-ai:/);
  assert.match(units[1], /^RestrictAddressFamilies=AF_UNIX$/m);
  for (const [i, body] of units.entries()) {
    const role = i ? 'agent' : 'store';
    const socket = '/run/revive-' + site.id + (i ? '-entry' : '-origin');
    assert.ok(body.includes('ReadWritePaths=' + state + '-' + role + ' -' + socket));
    assert.match(body, /^ExecStart=\/usr\/bin\/flock --no-fork -n -E 73 /m);
    assert.ok(body.includes('/units/endpoint.py ' + site.id + ' ' + role + ' prepare'));
    assert.ok(body.includes('/units/endpoint.py ' + site.id + ' ' + role + ' cleanup'));
    assert.equal(body.includes(host.read(root + '/credentials/link').toString()), false);
  }
  if (process.platform === 'linux') {
    const syntax = spawnSync('/usr/bin/python3', ['-IB', '-c', 'import ast,sys;ast.parse(sys.stdin.read())'],
      { input: host.read(root + '/units/endpoint.py') });
    assert.equal(syntax.status, 0);
  }
});

test('只有明确持久化才启动，验证探测两项活动单元，回退按代理、店铺顺序停用并可重试', async t => {
  const { activate, inspect, install, rollback, active, links, host, log } = lab(t);
  denied(await activate(approve));
  passed(await install(kit));
  denied(await activate(kit));
  assert.equal(active.size, 0);
  passed(await activate(approve));
  passed(await inspect({ ...kit, active: true }));
  passed(await install(kit));
  passed(await activate(approve));
  assert.deepEqual([...active], [store, agent]);
  for (const unit of [agent, store]) assert.equal(links.get(wants + unit), parent + unit);
  assert.equal(log.filter(x => x === 'offline').length, 2);
  assert.equal(log.filter(x => x === 'probe').length, 4);
  assert.deepEqual(log.filter(x => x.startsWith('start')), ['start ' + store, 'start ' + agent]);
  passed(await rollback(kit));
  passed(await rollback(kit));
  assert.deepEqual(log.filter(x => x.startsWith('stop')), ['stop ' + agent, 'stop ' + store]);
  assert.equal(links.size + active.size, 0);
  for (const name of [agent, store]) assert.equal(host.stat(parent + name), undefined);
  for (const name of [db, history, privateKey, root + '/credentials/link', root + '/nginx.conf']) assert.ok(host.stat(name));
  passed(await install(kit));
});

test('维护未生效时不启动，失败清理须再次确认维护，重试不影响在线服务', async t => {
  let paused = false, probes = 0;
  const { install, activate, rollback, host, log, active, links } = lab(t, async target => {
    probes++;
    assert.deepEqual(target, site);
    if (!paused) throw Error('TLS failed');
  });
  const managed = { ...approve, generation: 0 };
  passed(await install(managed));
  denied(await activate(managed));
  assert.equal(probes, 1);
  assert.ok(!log.some(line => line.startsWith('start')));
  for (const name of [store, agent]) assert.equal(host.stat(parent + name), undefined);
  assert.equal(links.size, 0);
  paused = true;
  assert.equal((await activate(managed)).started, true);
  paused = false;
  assert.equal((await activate(managed)).started, false);
  assert.equal(probes, 2);
  const abort = () => rollback({ ...managed, failedStart: true });
  denied(await abort());
  assert.equal(active.size, 2);
  assert.equal(links.size, 2);
  paused = true;
  passed(await abort());
  assert.equal(active.size, 0);
  assert.equal(links.size, 0);
  assert.equal((await activate(managed)).started, true);
});

// Exercise the CLI and the installer together, with no real units or network.
function managedLab(t, requireMaintenance) {
  const fixture = lab(t, requireMaintenance);
  const { binding, privateKey } = newBinding(site);
  const check = { title: '模拟验收', detail: '测试', passed: true };
  const approval = signApproval(binding, privateKey, { ok: true, rules: [check] }, Date.now(), managedScope);
  const records = [];
  const ops = { checkIngress() {}, pauseIngress() {}, switchIngress: (_, verify) => verify() };
  for (const method of ['install', 'activate', 'inspect', 'rollback'])
    ops[method] = args => fixture[method]({ ...args, source: kit.source });
  const invoke = action => operate(action, binding, ops, {
    confirmation: '--confirm-' + site.id, approval, probe: async () => check,
    record: kind => records.push(kind)
  });
  return { ...fixture, invoke, records };
}

test('登记开机启动后查询中断会清理本次服务，原批准可重试，在线重试不误停', async t => {
  const { host, links, active, invoke, records, log } = managedLab(t, async () => {});
  const unit = host.unit;
  let queries = 0;
  host.unit = name => {
    if (links.size === 2 && ++queries === 3) throw Error('systemctl interrupted');
    return unit(name);
  };
  await assert.rejects(invoke('deploy'));
  assert.deepEqual(records, []);
  assert.equal(active.size, 0);
  assert.equal(links.size, 0);
  for (const name of [store, agent]) assert.equal(host.stat(parent + name), undefined);
  await invoke('deploy');
  assert.deepEqual(records, ['active']);
  queries = 0;
  await assert.rejects(invoke('deploy'));
  assert.deepEqual(records, ['active']);
  assert.equal(active.size, 2);
  assert.equal(links.size, 2);
  assert.equal(log.filter(line => line.startsWith('stop ')).length, 2);
});

test('Ubuntu 升级后不能新部署，但已安装站点仍能完成撤回', async t => {
  const { host, invoke, active, links } = managedLab(t);
  await invoke('deploy');
  host.platform = action => {
    if (!supportedUbuntu('ID=ubuntu\nVERSION_ID="26.04"', action)) throw Error('unsupported');
  };
  await assert.rejects(invoke('deploy'));
  assert.equal(active.size, 2);
  await invoke('withdraw');
  assert.equal(active.size, 0);
  assert.equal(links.size, 0);
  assert.equal(supportedUbuntu('ID=debian', 'rollback'), false);
});

test('撤回在入口操作后持锁复验，失败不关闭轮次、不停服务、不签收，修复后可重复撤回', async t => {
  let paused = true;
  const { host, invoke, records, active, links, log } = managedLab(t, async () => {
    if (!paused) throw Error('maintenance changed');
  });
  const generation = () => JSON.parse(host.read(root + '/credentials/approval-state'));
  await invoke('deploy');
  paused = false;
  await assert.rejects(invoke('withdraw'));
  assert.deepEqual(generation(), { generation: 0, open: true });
  assert.deepEqual(records, ['active']);
  assert.equal(active.size, 2);
  assert.equal(links.size, 2);
  assert.ok(!log.some(line => line.startsWith('stop ')));
  paused = true;
  await invoke('withdraw');
  await invoke('withdraw');
  assert.deepEqual(records, ['active', 'withdrawn', 'withdrawn']);
  assert.equal(active.size, 0);
  assert.equal(links.size, 0);
  assert.deepEqual(generation(), { generation: 1, open: false });
});

test('停服后维护状态变化时不签收，修复后补发原轮次收据', async t => {
  let drift = false;
  const { invoke, records, active, host } = managedLab(t, async () => {
    if (drift && !active.size) throw Error('lost maintenance');
  });
  await invoke('deploy');
  drift = true;
  await assert.rejects(invoke('withdraw'));
  assert.deepEqual(records, ['active']);
  assert.equal(active.size, 0);
  drift = false;
  await invoke('withdraw');
  assert.deepEqual(records, ['active', 'withdrawn']);
  assert.deepEqual(JSON.parse(host.read(root + '/credentials/approval-state')), { generation: 1, open: false });
});

test('撤回后旧批准和手工启动均失效，重复撤回不推进轮次', async t => {
  const { install, activate, inspect, rollback, active, host } = lab(t);
  const managed = { ...approve, generation: 0 };
  passed(await install(kit));
  passed(await activate(managed));
  passed(await activate(managed));
  denied(await rollback(kit));
  const stop = () => rollback({ ...kit, managed: true });
  assert.equal((await stop()).revokedGeneration, 0);
  assert.equal((await stop()).revokedGeneration, 0);
  assert.equal((await activate(managed)).revoked, true);
  assert.equal((await activate(approve)).revoked, true);
  assert.equal((await inspect({ ...managed, active: true })).revoked, true);
  assert.equal(active.size, 0);
  const next = { ...approve, generation: 1 };
  passed(await activate(next));
  assert.ok(host.stat(root + '/credentials/approval-state'));
  assert.equal((await stop()).revokedGeneration, 1);
  assert.equal((await activate(next)).revoked, true);
  assert.equal(active.size, 0);
});

test('两次都在安装和启动之间中断，撤回只签发当轮收据', async t => {
  const { install, activate, rollback, active } = lab(t);
  const stop = () => rollback({ ...kit, managed: true });
  assert.equal((await install({ ...kit, generation: 1 })).revoked, true);
  for (const generation of [0, 1]) {
    passed(await install({ ...kit, generation }));
    assert.equal((await stop()).revokedGeneration, generation);
    assert.equal((await stop()).revokedGeneration, generation);
    assert.equal((await activate({ ...approve, generation })).revoked, true);
    assert.equal(active.size, 0);
  }
});

test('单元删除后重载中断，拒绝误报成功，核对并重载后可补回当次收据', async t => {
  const { install, activate, rollback, host, active } = lab(t);
  const stop = () => rollback({ ...kit, managed: true });
  passed(await install({ ...kit, generation: 0 }));
  passed(await activate({ ...approve, generation: 0 }));
  const unit = host.unit;
  host.reload = () => {
    host.unit = name => ({ ...unit(name), LoadState: 'loaded', NeedDaemonReload: 'yes', FragmentPath: parent + name });
    throw Error('reload interrupted');
  };
  denied(await stop());
  assert.equal(active.size, 0);
  denied(await stop());
  host.unit = unit;
  assert.equal((await stop()).revokedGeneration, 0);
});

test('版本、目录、账号、数据库或权限不符合要求时不准备服务', async t => {
  const { install, host, meta, path, put } = lab(t);
  for (const id of ['../other', 'rv-123', 'rv-0123456789abc'])
    denied(await install({ ...kit, site: { ...site, id } }));
  for (const origin of ['http://store.example.test', site.origin + ':8443', site.origin + '/path', site.origin + '\nother'])
    denied(await install({ ...kit, site: { ...site, origin } }));
  for (const [name, update] of [[db, { nlink: 2 }], [history, { mode: 0o644 }], [privateKey, { uid: 12 }],
    [shop, { mode: 0o777 }], [dirnameUnix(db), { uid: 1302 }], [kit.source, { mode: 0o775 }]]) {
    const original = meta.get(name);
    meta.set(name, { ...original, ...update });
    denied(await install(kit));
    meta.set(name, original);
  }
  for (const name of [kit.source + '/SHA256SUMS', kit.source + '/runtime/start.mjs', shop + '/server.mjs']) {
    writeFileSync(path(name), 'synthetic');
    denied(await install(kit));
    writeFileSync(path(name), data.get(name));
  }
  const prior = host.account;
  host.account = () => ({ uid: 33, gid: 33 });
  denied(await install(kit));
  host.account = prior;
  for (const name of [db + '-wal', history + '-journal', state + '-store/setup.key', parent + store]) {
    put(name, 'synthetic');
    denied(await install(kit));
    host.remove(name);
  }
  host.offline = () => { throw Error('synthetic private detail'); };
  denied(await install(kit));
  assert.equal(host.stat(root), undefined);
});

test('链路或第二项启动失败时撤销本次单元，已运行时探测失败不会停止现有服务', async t => {
  const { install, activate, inspect, host, active, links } = lab(t);
  passed(await install(kit));
  const { start, probe } = host;
  host.start = name => { if (name === agent) throw Error('synthetic start'); start(name); };
  denied(await activate(approve));
  assert.equal(active.size, 0);
  host.start = start;
  host.probe = async () => { throw Error('synthetic probe'); };
  denied(await activate(approve));
  assert.equal(links.size + active.size, 0);
  assert.equal(host.stat(parent + agent), undefined);
  host.probe = probe;
  passed(await activate(approve));
  host.probe = async () => { throw Error('synthetic outage'); };
  denied(await inspect({ ...kit, active: true }));
  denied(await activate(approve));
  assert.equal(links.size + active.size, 4);
});

test('错站点、单元篡改、外部覆盖或非本站链接均不能停服务', async t => {
  const { install, activate, rollback, host, path, active, log, links } = lab(t);
  passed(await install(kit));
  passed(await activate(approve));
  denied(await rollback({ ...kit, site: { ...site, origin: 'https://other.example.test' } }));
  const original = host.unit;
  for (const overrides of [{ FragmentPath: '/etc/foreign' }, { DropInPaths: '/etc/override' }, { NeedDaemonReload: 'yes' }]) {
    host.unit = name => ({ ...original(name), ...(name === store ? overrides : {}) });
    denied(await rollback(kit));
  }
  host.unit = original;
  links.set(wants + store, '/etc/foreign');
  denied(await rollback(kit));
  links.set(wants + store, parent + store);
  writeFileSync(path(parent + store), 'synthetic different service');
  denied(await rollback(kit));
  assert.equal(active.size, 2);
  assert.equal(log.some(line => line.startsWith('stop')), false);
});

test('停服后复核遗留端点，清理失败保留注册供核对后重试', async t => {
  const { install, activate, rollback, host, active } = lab(t);
  passed(await install(kit));
  passed(await activate(approve));
  let retained = true;
  const original = host.stat;
  host.stat = file => retained && file === '/run/revive-' + site.id + '-origin' ? {} : original(file);
  host.cleanup = () => { throw Error('Unrecognized endpoint'); };
  denied(await rollback(kit));
  assert.equal(active.size, 0);
  for (const unit of [store, agent]) assert.ok(host.stat(parent + unit));
  host.cleanup = (script, id, role) => {
    assert.equal(script, root + '/units/endpoint.py');
    assert.equal(id, site.id);
    assert.equal(role, 'store');
    retained = false;
  };
  passed(await rollback(kit));
  assert.equal(retained, false);
});

test('单元或开机链接仅写入第一项时失败，撤销已建项且保留配置', async t => {
  const { install, activate, host, active, links } = lab(t);
  passed(await install(kit));
  const { write, link } = host;
  host.write = (name, ...args) => {
    if (name === parent + agent) throw Error('synthetic write failure');
    write(name, ...args);
  };
  denied(await activate(approve));
  assert.equal(host.stat(parent + store), undefined);
  host.write = write;
  host.link = (target, path) => {
    if (path === wants + agent) throw Error('synthetic link failure');
    link(target, path);
  };
  denied(await activate(approve));
  assert.equal(active.size + links.size, 0);
  for (const unit of [store, agent]) {
    assert.equal(host.stat(parent + unit), undefined);
    assert.ok(host.stat(root + '/units/' + unit));
  }
  assert.ok(host.stat(root + '/credentials/link'));
});

test('保护目录权限变化或符号链接时拒绝复验，不覆盖已有安装', async t => {
  const { install, inspect, activate, host, meta, links } = lab(t);
  passed(await install(kit));
  const credentials = root + '/credentials';
  const original = host.read(credentials + '/front');
  meta.set(credentials, { mode: 0o755 });
  denied(await install(kit));
  denied(await activate(approve));
  meta.set(credentials, { mode: 0o700 });
  for (const name of [root + '/units', credentials, kit.source, shop, dirnameUnix(db)]) {
    links.set(name, '/tmp/foreign');
    denied(await inspect(kit));
    links.delete(name);
  }
  assert.deepEqual(host.read(credentials + '/front'), original);
  passed(await inspect(kit));
});

test('仅完整确认单元不存在时接受 systemctl show 的状态 4，其他错误和不一致结果中止', () => {
  const stdout = 'LoadState=not-found\nActiveState=inactive\nFragmentPath=\nDropInPaths=\nMainPID=0\n';
  for (const status of [0, 4]) assert.equal(unitStatus({ status, stdout }).LoadState, 'not-found');
  for (const status of [1, 3, 5, null]) assert.throws(() => unitStatus({ status, stdout }));
  for (const text of ['', 'LoadState=not-found', stdout + 'LoadState=loaded',
    stdout.replace('not-found', 'loaded'), stdout.replace('inactive', 'active'),
    stdout.replace('MainPID=0', 'MainPID=93'), stdout.replace('FragmentPath=', 'FragmentPath=/foreign')])
    assert.throws(() => unitStatus({ status: 4, stdout: text }));
});

if (process.platform === 'linux') {
  test('非特权 Linux 在测试目录复验 flock 生命周期和生成单元的静态语法', async t => {
    const { install, path } = lab(t);
    passed(await install(kit));
    const release = system.directoryLock(path(root));
    try { assert.throws(() => system.directoryLock(path(root))); }
    finally { release(); }
    system.directoryLock(path(root))();
    system.verify([store, agent].map(name => path(root + '/units/' + name)));
  });
}
