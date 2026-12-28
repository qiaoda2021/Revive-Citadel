import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { ingressWorkflow, maintenance } from './ingress.mjs';
import { nginxConfig } from './install.mjs';

const site = { id: 'rv-abcdef012345', origin: 'https://shop.example.test' };
const root = '/opt/revive-sites/' + site.id;
const folder = '/etc/nginx/revive-sites';
const route = folder + '/' + site.id + '.conf';
const active = 'include ' + root + '/nginx.conf;\n';
const paused = maintenance(site);
const template = root + '/nginx.conf';
const proxy = root + '/credentials/proxy.conf';

// All writes and renames operate on real temporary files. Directory fsync,
// ownership, lock contention, TLS replies and both subprocesses are simulated.
function lab(t, initial = paused) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'revive-ingress-'));
  function path(name) {
    const result = resolve(dir, '.' + name);
    assert.ok(name.startsWith('/') && (result === dir || result.startsWith(dir + sep)));
    return result;
  }
  function put(name, text) {
    fs.mkdirSync(dirname(path(name)), { recursive: true });
    fs.writeFileSync(path(name), text);
  }
  put(route, initial);
  put(template, nginxConfig(site));
  put(proxy, 'synthetic private include');
  const disk = () => fs.readFileSync(path(route), 'utf8');
  const meta = new Map(), open = new Map(), commands = [], requests = [], log = [];
  const state = { loaded: initial, fail: new Set(), locked: false };
  const stats = (name, st) => st && {
    dev: st.dev, ino: st.ino, nlink: st.nlink, size: st.size, uid: 0, gid: 0,
    isFile: () => st.isFile(), isDirectory: () => st.isDirectory(),
    mode: name === root + '/credentials' ? 0o700 : st.isDirectory() ? 0o755 : 0o600,
    ...meta.get(name)
  };
  const folderFd = Symbol('directory');
  const io = {
    lstatSync: (name, opts) => stats(name, fs.lstatSync(path(name), opts)),
    openSync(name, flags, mode) {
      if (name === folder) return folderFd;
      assert.notEqual(name, proxy);
      const fd = fs.openSync(path(name), flags, mode);
      open.set(fd, name);
      return fd;
    },
    fstatSync: fd => stats(open.get(fd), fs.fstatSync(fd)),
    readFileSync: fd => fs.readFileSync(fd),
    writeFileSync: (fd, data) => fs.writeFileSync(fd, data),
    fsyncSync(fd) { if (fd !== folderFd) fs.fsyncSync(fd); },
    closeSync(fd) {
      if (fd !== folderFd) {
        fs.closeSync(fd);
        open.delete(fd);
      }
    },
    unlinkSync(name) { fs.unlinkSync(path(name)); },
    renameSync(from, to) {
      assert.match(from, /^\/etc\/nginx\/revive-sites\/\.revive-[a-f0-9]{32}\.tmp$/);
      assert.equal(to, route);
      fs.renameSync(path(from), path(to));
      log.push(disk() === paused ? 'pause' : 'switch');
    }
  };
  const ops = ingressWorkflow({
    io, platform() { if (state.unprivileged) throw Error('not root'); },
    lock(name) {
      assert.equal(name, '/opt');
      if (state.locked) throw Error('busy');
      state.locked = true;
      return () => { state.locked = false; };
    },
    spawn(tool, args, options) {
      commands.push({ tool, args, options });
      const reload = tool === '/usr/bin/systemctl';
      log.push(reload ? 'reload' : 'check');
      state.onCommand?.(commands.length);
      if (state.fail.has(commands.length)) return { status: 1, stderr: 'hidden diagnostics' };
      if (reload) state.loaded = disk();
      return { status: 0 };
    },
    send(options, callback) {
      requests.push(options);
      log.push('tls');
      const req = new EventEmitter();
      req.end = () => {
        if (state.tlsError) return req.emit('error', Error('hidden TLS detail'));
        const response = {
          socket: { authorized: true }, statusCode: state.loaded === paused ? 503 : 200,
          headers: { 'x-revive-maintenance': site.id, 'cache-control': 'no-store' }, destroy() {}
        };
        state.onResponse?.(response);
        callback(response);
      };
      return req;
    },
    wait: async ms => { log.push('wait ' + ms); }
  });
  const verify = async () => {
    log.push('verify');
    assert.equal(state.loaded, active);
  };
  t.after(() => {
    try {
      assert.equal(open.size, 0);
      assert.equal(state.locked, false);
      assert.ok(fs.readdirSync(path(folder)).every(name => !name.endsWith('.tmp')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  return { ...ops, verify, disk, put, path, io, state, meta, commands, requests, log };
}

test('维护文件只覆盖原有三类 Revive 路由，拒绝非法站点和附加字段', () => {
  assert.equal(paused.match(/return 503;/g).length, 3);
  assert.equal(paused.match(/add_header X-Revive-Maintenance rv-abcdef012345 always;/g).length, 3);
  assert.deepEqual(paused.match(/^location .+$/gm), nginxConfig(site).match(/^location .+$/gm));
  assert.doesNotMatch(paused, /proxy_pass|include |location = \/ /);
  for (const invalid of [{ id: '../other' }, { id: 'rv-ABCDEF012345' }, { origin: 'http://shop.example.test' },
    { origin: 'https://shop.example.test:8443' }, { origin: 'https://x.net;\ninclude /tmp/a;' }, { path: route }])
    assert.throws(() => maintenance({ ...site, ...invalid }));
});

test('只读检查可在安装前运行，启用时核对本站模板和嵌套片段，拒绝额外字节', t => {
  const a = lab(t);
  fs.unlinkSync(a.path(template));
  assert.equal(a.checkIngress(site), undefined);
  a.put(route, active);
  assert.throws(() => a.checkIngress(site));
  a.put(template, nginxConfig(site));
  a.checkIngress(site);
  assert.throws(() => a.checkIngress({ ...site, origin: 'https://other.example.test' }));
  a.put(template, nginxConfig(site) + '# changed\n');
  assert.throws(() => a.checkIngress(site));
  a.put(template, nginxConfig(site));
  for (const other of [active.trim(), paused + '\n', active.replace(site.id, 'rv-123456abcabc'), 'unknown']) {
    a.put(route, other);
    assert.throws(() => a.checkIngress(site));
  }
  fs.unlinkSync(a.path(route));
  assert.throws(() => a.checkIngress(site));
  assert.deepEqual(a.log, []);
});

test('拒绝不可信目录、非独占片段、链接与非管理员，拒绝时不替换也不执行命令', async t => {
  const a = lab(t, active);
  for (const [name, change] of [
    ['/etc', { uid: 100 }], [folder, { mode: 0o775 }], ['/etc/nginx', { isDirectory: () => false }],
    [route, { mode: 0o640 }], [route, { uid: 100 }], [route, { gid: 100 }], [route, { isFile: () => false }],
    [root, { isDirectory: () => false }], [root + '/credentials', { mode: 0o755 }],
    [template, { nlink: 2 }], [proxy, { isFile: () => false }], [proxy, { uid: 10 }]
  ]) {
    a.meta.set(name, change);
    assert.throws(() => a.checkIngress(site));
    await assert.rejects(a.pauseIngress(site));
    a.meta.clear();
  }
  a.state.unprivileged = true;
  await assert.rejects(a.switchIngress(site, a.verify));
  a.state.unprivileged = false;
  await assert.rejects(a.switchIngress(site));
  fs.linkSync(a.path(route), a.path('/etc/other'));
  assert.throws(() => a.checkIngress(site));
  await assert.rejects(a.pauseIngress(site));
  assert.equal(a.disk(), active);
  assert.deepEqual(a.log, []);
});

test('启动前分别验证三条真实维护路由，拒绝未加载、错误证书与磁盘接流配置', async t => {
  const a = lab(t);
  await a.requireMaintenance(site);
  assert.deepEqual(a.requests.map(r => r.path), ['/api/revive/session', '/revive', '/revive/security/']);
  a.state.loaded = active;
  await assert.rejects(a.requireMaintenance(site));
  a.state.loaded = paused;
  a.state.tlsError = true;
  await assert.rejects(a.requireMaintenance(site));
  a.state.tlsError = false;
  a.state.onResponse = res => { if (a.requests.at(-1).path === '/revive') res.statusCode = 200; };
  await assert.rejects(a.requireMaintenance(site));
  a.state.onResponse = undefined;
  a.put(route, active);
  await assert.rejects(a.requireMaintenance(site));
  assert.ok(!a.log.includes('reload'));
});

test('先检查、原子替换、复查再重载，按本站身份验证，重复调用不再替换或重载', async t => {
  const a = lab(t);
  a.put(folder + '/other.conf', 'unrelated');
  await a.switchIngress(site, a.verify);
  assert.equal(a.disk(), active);
  a.checkIngress(site);
  await a.switchIngress(site, a.verify);
  await a.pauseIngress(site);
  assert.equal(a.disk(), paused);
  await a.pauseIngress(site);
  const routes = ['/api/revive/session', '/revive', '/revive/security/'];
  assert.deepEqual(a.requests.map(req => req.path), [...routes, ...routes, ...routes]);
  assert.deepEqual(a.log, ['check', 'tls', 'tls', 'tls', 'switch', 'check', 'reload', 'verify', 'check', 'verify',
    'check', 'pause', 'check', 'reload', 'tls', 'tls', 'tls', 'check', 'tls', 'tls', 'tls']);
  assert.equal(fs.readFileSync(a.path(folder + '/other.conf'), 'utf8'), 'unrelated');
  for (const { tool, args, options } of a.commands) {
    if (tool === '/usr/sbin/nginx') assert.deepEqual(args, ['-t']);
    else {
      assert.equal(tool, '/usr/bin/systemctl');
      assert.deepEqual(args, ['--no-ask-password', 'reload', 'nginx']);
    }
    assert.equal(options.stdio, 'ignore');
    assert.ok(!options.shell);
    assert.deepEqual(Object.keys(options.env).sort(), ['LANG', 'PATH', 'SYSTEMD_PAGER']);
  }
  for (const request of a.requests) {
    assert.equal(request.host, '127.0.0.1');
    assert.equal(request.port, 443);
    assert.equal(request.servername, 'shop.example.test');
    assert.deepEqual(request.headers, { Host: 'shop.example.test' });
    assert.equal(request.method, 'GET');
    assert.equal(request.rejectUnauthorized, true);
    assert.equal(request.agent, false);
  }
});

test('维护入口须已通过本机 TLS 生效，不能把其他站点或通用 503 当作成功', async t => {
  const a = lab(t);
  for (const wrong of [
    res => { res.socket.authorized = false; }, res => { res.statusCode = 200; },
    res => { delete res.headers['x-revive-maintenance']; },
    res => { res.headers['x-revive-maintenance'] = 'rv-123456abcdef'; },
    res => { res.headers['cache-control'] = 'public'; }, res => { res.headers['set-cookie'] = 'unsafe'; },
    res => { res.headers['x-revive-site'] = site.id; }, res => { res.headers['x-revive-defense'] = '1'; }
  ]) {
    a.state.onResponse = wrong;
    await assert.rejects(a.switchIngress(site, a.verify));
    assert.equal(a.disk(), paused);
  }
  a.state.tlsError = true;
  await assert.rejects(a.switchIngress(site, a.verify), error => !error.message.includes('hidden'));
  assert.ok(!a.log.includes('reload') && !a.log.includes('switch'));
});

test('首次检查失败不改文件，替换后语法检查或重载失败自动恢复并复验维护入口', async t => {
  for (const number of [1, 2, 3]) {
    const a = lab(t);
    a.state.fail.add(number);
    await assert.rejects(a.switchIngress(site, a.verify), error => !error.message.includes('hidden'));
    assert.equal(a.disk(), paused);
    assert.equal(a.state.loaded, paused);
    if (number === 1) assert.deepEqual(a.log, ['check']);
    else assert.deepEqual(a.log.slice(-6), ['pause', 'check', 'reload', 'tls', 'tls', 'tls']);
  }
});

test('仅重试只读验收，持续失败则恢复原文件，不回显底层错误', async t => {
  const a = lab(t);
  let calls = 0;
  await a.switchIngress(site, async () => { if (++calls < 3) throw Error('warming up'); });
  assert.equal(calls, 3);
  assert.equal(a.log.filter(item => item === 'reload').length, 1);
  await a.pauseIngress(site);
  calls = 0;
  await assert.rejects(a.switchIngress(site, async () => {
    if (++calls === 1) return false;
    throw Error('private detail');
  }), error => !error.message.includes('private'));
  assert.equal(calls, 5);
  assert.equal(a.disk(), paused);
  assert.equal(a.state.loaded, paused);
  assert.deepEqual(a.log.slice(-6), ['pause', 'check', 'reload', 'tls', 'tls', 'tls']);
});

test('持锁期间拒绝并行切换与撤回，结束后释放', async t => {
  const a = lab(t);
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  const pending = a.switchIngress(site, async () => { started.resolve(); await finish.promise; });
  await started.promise;
  await assert.rejects(a.pauseIngress(site));
  await assert.rejects(a.switchIngress(site, a.verify));
  finish.resolve();
  await pending;
  await a.pauseIngress(site);
  assert.equal(a.disk(), paused);
});

test('不覆盖检查时或验收时外部变更，不遗留写入失败的临时文件', async t => {
  const a = lab(t);
  a.state.onCommand = () => a.put(route, 'operator edit');
  await assert.rejects(a.switchIngress(site, a.verify));
  assert.equal(a.disk(), 'operator edit');
  assert.ok(!a.log.includes('reload'));
  const b = lab(t);
  await assert.rejects(b.switchIngress(site, async () => { b.put(route, 'manual'); throw Error('changed'); }));
  assert.equal(b.disk(), 'manual');
  assert.ok(!b.log.includes('pause'));
  const c = lab(t);
  c.io.fsyncSync = () => { throw Error('disk full'); };
  await assert.rejects(c.switchIngress(site, c.verify));
  assert.equal(c.disk(), paused);
  assert.ok(!c.log.includes('reload'));
});

for (const path of ['/revive', '/revive/security/']) {
  test('撤回时会话已维护但 ' + path + ' 仍为 200，修复后原地重试', async t => {
    const a = lab(t, active);
    a.state.onResponse = res => {
      if (a.requests.at(-1).path === path) res.statusCode = 200;
    };
    await assert.rejects(a.pauseIngress(site));
    assert.equal(a.disk(), paused);
    assert.equal(a.requests[0].path, '/api/revive/session');
    assert.ok(a.requests.some(req => req.path === path));
    await assert.rejects(a.pauseIngress(site));
    a.state.onResponse = undefined;
    a.requests.length = 0;
    await a.pauseIngress(site);
    assert.deepEqual(a.requests.map(req => req.path), ['/api/revive/session', '/revive', '/revive/security/']);
    assert.equal(a.log.filter(event => event === 'pause').length, 1);
  });
}

test('撤回失败保持维护配置，复跑可恢复文件和已加载入口的一致性', async t => {
  const a = lab(t, active);
  a.state.fail.add(3);
  await assert.rejects(a.pauseIngress(site));
  assert.equal(a.disk(), paused);
  assert.equal(a.state.loaded, active);
  await a.pauseIngress(site);
  assert.equal(a.state.loaded, paused);
  assert.equal(a.log.filter(item => item === 'pause').length, 1);
  assert.equal(a.log.at(-1), 'tls');
});

test('已有启用文件只在确认仍处于维护时补做重载，恢复接流失败则退回维护', async t => {
  const interrupted = lab(t, active);
  interrupted.state.loaded = paused;
  await interrupted.switchIngress(site, interrupted.verify);
  assert.equal(interrupted.state.loaded, active);
  assert.equal(interrupted.log.filter(event => event === 'reload').length, 1);
  assert.ok(!interrupted.log.includes('switch'));

  const broken = lab(t, active);
  broken.state.loaded = paused;
  await assert.rejects(broken.switchIngress(site, async () => false));
  assert.equal(broken.state.loaded, paused);
  assert.equal(broken.disk(), paused);
  assert.deepEqual(broken.log.slice(-6), ['pause', 'check', 'reload', 'tls', 'tls', 'tls']);

  const live = lab(t, active);
  await assert.rejects(live.switchIngress(site, async () => false));
  assert.equal(live.disk(), active);
  assert.equal(live.state.loaded, active);
  assert.ok(!live.log.includes('reload'));
});
