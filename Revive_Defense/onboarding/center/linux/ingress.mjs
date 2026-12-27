// The kit CLI authenticates the site and explicit traffic approval. There is
// no command-line entry, caller-selected path or generic nginx editor here.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { request } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { nginxConfig } from './install.mjs';
import { system } from './system.mjs';

const folder = '/etc/nginx/revive-sites';
function check(value) {
  if (!value) throw Error('Ingress check failed');
}

function plan(site) {
  const { id, origin } = site;
  check(Object.keys(site).length === 2);
  // Use the installer's exact site validation, locations and upstream template.
  const nginx = nginxConfig({ id, origin });
  const host = origin.slice(8);
  const root = '/opt/revive-sites/' + id;
  const paused = ['^~ /revive/security/', '^~ /api/revive/', '~ ^/revive(/|\\.html|/app\\.(js|css))?$']
    .map(location => [
      'location ' + location + ' {',
      '    if ($scheme != https) { return 403; }',
      '    if ($host != ' + host + ') { return 403; }',
      '    add_header Cache-Control no-store always;',
      '    add_header X-Revive-Maintenance ' + id + ' always;',
      '    return 503;', '}', ''
    ].join('\n')).join('');
  return { id, host, root, nginx, paused, path: folder + '/' + id + '.conf',
    active: 'include ' + root + '/nginx.conf;\n' };
}

export function maintenance(site) {
  return plan(site).paused;
}

// Verify the actual HTTPS virtual host, including after a compensating reload.
// Only a fresh anonymous local GET is allowed. Ignore the response body.
function pausedRoute({ id, host }, send, path) {
  return new Promise((resolve, reject) => {
    const req = send({
      host: '127.0.0.1', port: 443, servername: host, agent: false,
      method: 'GET', path, headers: { Host: host },
      rejectUnauthorized: true, signal: AbortSignal.timeout(2000)
    }, res => {
      const h = res.headers;
      const valid = res.socket?.authorized === true && res.statusCode === 503 &&
        h['x-revive-maintenance'] === id && h['cache-control'] === 'no-store' &&
        h['set-cookie'] === undefined && h['x-revive-site'] === undefined && h['x-revive-defense'] === undefined;
      res.destroy();
      if (valid) resolve();
      else reject(Error('Maintenance not confirmed'));
    });
    req.on('error', reject);
    req.end();
  });
}

// Retry the whole set so one successful probe cannot mask a later mismatch.
async function pausedProbe(ctx, send) {
  for (const path of ['/api/revive/session', '/revive', '/revive/security/'])
    await pausedRoute(ctx, send, path);
}

const same = (a, b) => a.dev === b.dev && a.ino === b.ino;

// A separate adapter lets the unprivileged tests exercise the same transaction
// without ever invoking nginx, changing live files or connecting to a server.
export function ingressWorkflow({ io, platform, lock, spawn, send, wait }) {
  function directory(path) {
    let current = '';
    for (const part of path.split('/')) {
      if (part) current += '/' + part;
      const st = io.lstatSync(current || '/');
      check(st.isDirectory() && st.uid === 0 && st.gid === 0 && !(st.mode & 0o022));
    }
  }

  function regular(st) {
    check(st.isFile() && st.uid === 0 && st.gid === 0 && st.nlink === 1 &&
      (st.mode & 0o7777) === 0o600 && st.size > 0 && st.size <= 16384);
    return st;
  }

  function read(path) {
    const entry = regular(io.lstatSync(path));
    const fd = io.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      check(same(entry, regular(io.fstatSync(fd))));
      const bytes = io.readFileSync(fd);
      check(bytes.length === entry.size);
      return { entry, bytes };
    } finally { io.closeSync(fd); }
  }

  function installed(ctx) {
    directory(ctx.root + '/credentials');
    check((io.lstatSync(ctx.root + '/credentials').mode & 0o7777) === 0o700);
    check(read(ctx.root + '/nginx.conf').bytes.equals(Buffer.from(ctx.nginx)));
    // The CLI checks the paired secret during active service inspection.
    // Only check the nested include's metadata here, never read the token.
    regular(io.lstatSync(ctx.root + '/credentials/proxy.conf'));
  }

  function current(ctx, previous) {
    directory(folder);
    const file = read(ctx.path);
    if (previous) check(same(previous.entry, file.entry) && previous.bytes.equals(file.bytes));
    if (file.bytes.equals(Buffer.from(ctx.active))) file.active = true;
    else check(file.bytes.equals(Buffer.from(ctx.paused)));
    return file;
  }

  function checkIngress(site) {
    try {
      platform();
      const ctx = plan(site);
      if (current(ctx).active) installed(ctx);
    } catch { throw Error('请核对本站专用入口文件、权限和内容。'); }
  }

  // Only a root-owned, non-writable directory can reach rename. Re-read the
  // original immediately before replacing it. Never unlink an unknown entry.
  function replace(ctx, old, text) {
    directory(folder);
    const temp = folder + '/.revive-' + randomBytes(16).toString('hex') + '.tmp';
    const fd = io.openSync(temp, 'wx', 0o600);
    let created;
    try {
      try {
        created = io.fstatSync(fd);
        io.writeFileSync(fd, text);
        io.fsyncSync(fd);
      } finally { io.closeSync(fd); }
      const next = read(temp);
      check(same(created, next.entry) && next.bytes.equals(Buffer.from(text)));
      current(ctx, old);
      io.renameSync(temp, ctx.path);
      return next;
    } catch (error) {
      const st = io.lstatSync(temp, { throwIfNoEntry: false });
      if (created && st?.isFile() && same(created, st)) io.unlinkSync(temp);
      throw error;
    }
  }

  function command(reload) {
    const result = spawn(reload ? '/usr/bin/systemctl' : '/usr/sbin/nginx',
      reload ? ['--no-ask-password', 'reload', 'nginx'] : ['-t'], {
        cwd: '/', stdio: 'ignore', timeout: 30000, killSignal: 'SIGKILL',
        env: { PATH: '/usr/sbin:/usr/bin', LANG: 'C', SYSTEMD_PAGER: 'cat' }
      });
    check(result.status === 0 && !result.error);
  }

  async function probe(verify) {
    const until = performance.now() + 3000;
    for (let i = 0; ; i++) {
      try {
        const result = await verify();
        check(result !== false && result?.passed !== false);
        return;
      } catch (error) {
        if (i === 4 || performance.now() >= until) throw error;
        await wait(150 * (i + 1));
      }
    }
  }

  // Called with the installer's /opt lock held. Never reload or repair here.
  async function requireMaintenance(site) {
    platform();
    const ctx = plan(site);
    const file = current(ctx);
    check(!file.active);
    command(false);
    await probe(() => pausedProbe(ctx, send));
    current(ctx, file);
  }

  async function apply(ctx, file, verify) {
    const fd = io.openSync(folder, fs.constants.O_DIRECTORY | fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try { io.fsyncSync(fd); } finally { io.closeSync(fd); }
    if (current(ctx, file).active) installed(ctx);
    command(false);
    if (current(ctx, file).active) installed(ctx);
    command(true);
    await probe(verify);
    if (current(ctx, file).active) installed(ctx);
  }

  async function change(site, enable, verify) {
    let release;
    try {
      platform();
      const ctx = plan(site);
      const paused = () => pausedProbe(ctx, send);
      if (!enable) verify = paused;
      check(typeof verify === 'function');
      directory('/opt');
      // Share the installer lock across sites, unit changes and nginx reloads.
      release = lock('/opt');
      const before = current(ctx);
      if (enable || before.active) installed(ctx);
      command(false);
      const unchanged = Boolean(before.active) === enable;
      if (unchanged) {
        let confirmed = false;
        try { await probe(verify); confirmed = true; } catch { /* Check for an interrupted reload below. */ }
        if (confirmed) {
          if (current(ctx, before).active) installed(ctx);
          return;
        }
      }
      if (enable) {
        // A previous run may have stopped between rename and reload. Never
        // restart traffic blindly if a live store just failed verification.
        await probe(paused);
        installed(ctx);
      }
      const next = unchanged ? before : replace(ctx, before, enable ? ctx.active : ctx.paused);
      try { await apply(ctx, next, verify); }
      catch {
        // A failed pause must never reopen traffic. For a failed cutover,
        // restore only if this transaction still owns the exact staged file.
        if (enable) {
          const restored = replace(ctx, next, ctx.paused);
          await apply(ctx, restored, paused);
        }
        throw Error('Ingress not confirmed');
      }
    } catch {
      throw Error('入口变更未完成。请核对维护状态、Nginx 配置及本机 HTTPS，暂勿停止店铺服务。');
    } finally { release?.(); }
  }

  return { checkIngress, requireMaintenance, switchIngress: (site, verify) => change(site, true, verify),
    pauseIngress: site => change(site, false) };
}

export const { checkIngress, requireMaintenance, switchIngress, pauseIngress } = ingressWorkflow({
  io: fs, spawn: spawnSync, send: request, wait: delay, lock: system.directoryLock,
  platform() {
    check(process.platform === 'linux' && process.getuid() === 0 && process.geteuid() === 0 &&
      process.getegid() === 0 && process.versions.node.startsWith('24.'));
  }
});
