// The production adapter has fixed paths. It never interprets shell fragments,
// caller-supplied destinations, inherited model settings or a test root.
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { renameSync, fsyncSync, chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync,
  readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';

function requireTrue(value) {
  if (!value) throw Error('Local check failed');
}

function execute(tool, args, fd) {
  return spawnSync(tool, args, {
    cwd: '/', encoding: 'utf8', maxBuffer: 262144, timeout: 90000,
    stdio: fd === undefined ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe', fd],
    env: { PATH: '/usr/sbin:/usr/bin', LANG: 'C', SYSTEMD_PAGER: 'cat' }
  });
}

function run(tool, args, fd) {
  const result = execute(tool, args, fd);
  requireTrue(result.status === 0);
  return result.stdout.trim();
}

// Only "systemctl show" may return LSB 4 for a nonexistent service.
// Never interpret a command failure or partial response as an available name.
export function unitStatus({ status, stdout }) {
  requireTrue(status === 0 || status === 4);
  const unit = Object.create(null);
  for (const line of stdout.trim().split('\n')) {
    const i = line.indexOf('=');
    const key = line.slice(0, i);
    requireTrue(i > 0 && !Object.hasOwn(unit, key));
    unit[key] = line.slice(i + 1);
  }
  requireTrue(unit.LoadState && unit.ActiveState);
  if (status === 4) requireTrue(unit.LoadState === 'not-found' && unit.ActiveState === 'inactive' &&
    !unit.FragmentPath && !unit.DropInPaths && (!unit.MainPID || unit.MainPID === '0'));
  return unit;
}

function ctl(...args) {
  return run('/usr/bin/systemctl', ['--no-ask-password', ...args]);
}

function account(name) {
  // This adapter supports local, dedicated users and private primary groups.
  const rows = path => readFileSync(path, 'utf8').trimEnd().split('\n').map(line => line.split(':'));
  const users = rows('/etc/passwd'), groups = rows('/etc/group');
  const found = users.find(parts => parts[0] === name);
  const uid = Number(found?.[2]), gid = Number(found?.[3]);
  const group = groups.find(parts => parts[0] === name);
  requireTrue(uid > 0 && gid > 0 && Number(group?.[2]) === gid &&
    users.filter(parts => Number(parts[2]) === uid || Number(parts[3]) === gid).length === 1 &&
    groups.filter(parts => Number(parts[2]) === gid).length === 1 &&
    group[3].split(',').every(member => !member || member === name) &&
    groups.every(parts => parts === group || !parts[3].split(',').includes(name)) &&
    /\/(false|nologin)$/.test(found[6]));
  return { uid, gid };
}

function directoryLock(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    // Inherited descriptor 3 shares the open file description with this process.
    // Closing the last descriptor releases flock, including on process exit.
    run('/usr/bin/flock', ['-n', '3'], fd);
    return () => closeSync(fd);
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

function offline(store, agent, checkpoint) {
  const releaseStore = directoryLock(store);
  try {
    const releaseAgent = directoryLock(agent);
    try {
      // Never forward checkpoint results, row data or Python diagnostics.
      run('/usr/bin/python3', ['-IB', checkpoint, store + '/store.sqlite', agent + '/defense.sqlite']);
      run('/usr/bin/python3', ['-IB', '-c', [
        'import sqlite3,sys',
        'db = sqlite3.connect("file:" + sys.argv[1] + "?mode=ro&immutable=1", uri=True)',
        'db.execute("PRAGMA trusted_schema=OFF")',
        'owner = db.execute("SELECT COUNT(*) FROM users WHERE role=?", ("owner",)).fetchone()',
        'model = db.execute("SELECT 1 FROM ai_settings WHERE id=1").fetchone()',
        'sys.exit(0 if owner == (1,) and model == (1,) else 1)'
      ].join('\n'), store + '/store.sqlite']);
    } finally { releaseAgent(); }
  } finally { releaseStore(); }
}

function session(site, entry, front) {
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath: entry + '/http.sock', path: '/api/revive/session', method: 'GET',
      agent: false, signal: AbortSignal.timeout(2000),
      headers: { host: site.origin.slice(8), 'x-real-ip': '127.0.0.1',
        'x-forwarded-proto': 'https', 'x-revive-proxy': front }
    }, response => {
      let text = '';
      response.on('error', reject);
      response.setEncoding('utf8');
      response.on('data', chunk => {
        text += chunk;
        if (text.length > 4096) response.destroy(Error('Oversize'));
      });
      response.on('end', () => {
        try {
          const body = JSON.parse(text);
          requireTrue(response.statusCode === 200 && response.headers['x-revive-defense'] === '1' &&
            response.headers['set-cookie'] === undefined && response.headers['cache-control'] === 'no-store' &&
            /^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers['content-type']) &&
            Object.keys(body).length === 4 && body.online === true && body.user === null &&
            body.setup === false && body.ai === false);
          resolve();
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function probe(ctx, front) {
  const end = Date.now() + 15000;
  for (;;) {
    try {
      for (const role of ['store', 'agent']) {
        const { pipe, uid, peer } = ctx[role];
        const parent = lstatSync(pipe);
        requireTrue(parent.isDirectory() && parent.uid === uid && parent.gid === peer &&
          (parent.mode & 0o7777) === 0o2710);
        const socket = lstatSync(pipe + '/http.sock');
        requireTrue(socket.isSocket() && socket.uid === uid && socket.gid === peer &&
          (socket.mode & 0o7777) === 0o660);
      }
      const dir = lstatSync(ctx.control);
      requireTrue(dir.isDirectory() && dir.uid === ctx.agent.uid && (dir.mode & 0o7777) === 0o700);
      const policy = lstatSync(ctx.control + '/policy.sock');
      requireTrue(policy.isSocket() && policy.uid === ctx.agent.uid && (policy.mode & 0o7777) === 0o700);
      break;
    } catch (error) {
      if (Date.now() >= end) throw error;
      await delay(150);
    }
  }
  await session(ctx.site, ctx.agent.pipe, front);
}

export function supportedUbuntu(release, action) {
  // Keep an existing Ubuntu installation inspectable and removable after an OS upgrade.
  return /^ID=ubuntu$/m.test(release) &&
    (action === 'rollback' || action === 'inspect' || /^VERSION_ID="24\.04"$/m.test(release));
}

export const system = {
  platform(action) {
    requireTrue(process.platform === 'linux' && process.getuid() === 0 && process.geteuid() === 0 &&
      process.versions.node.startsWith('24.') && supportedUbuntu(readFileSync('/usr/lib/os-release', 'utf8'), action) &&
      Number(/^systemd (\d+)/.exec(run('/usr/bin/systemctl', ['--version']))?.[1]) >= 255);
  },
  prerequisites() {
    const node = lstatSync('/opt/revive/node');
    requireTrue(node.isFile() && node.uid === 0 && !(node.mode & 0o022) && (node.mode & 0o005) === 0o005 &&
      /^v24\./.test(run('/opt/revive/node', ['--version'])));
    run('/usr/sbin/nginx', ['-v']);
    run('/usr/bin/python3', ['-IB', '-c', 'import sqlite3,sys;sys.exit(sqlite3.sqlite_version_info < (3,37))']);
    run('/usr/bin/flock', ['--version']);
  },
  account, offline, probe, directoryLock,
  cleanup: (script, site, role) => run('/usr/bin/python3', ['-IB', script, site, role, 'cleanup']),
  stat: path => lstatSync(path, { throwIfNoEntry: false }),
  read: path => readFileSync(path),
  mkdir(path, mode) {
    mkdirSync(path, { mode });
    chmodSync(path, mode);
  },
  write(path, data, mode) {
    writeFileSync(path, data, { flag: 'wx', mode, flush: true });
    chmodSync(path, mode);
  },
  replace(path, data) {
    const temporary = path + '.' + randomUUID();
    const fd = openSync(dirname(path), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      writeFileSync(temporary, data, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temporary, path);
      fsyncSync(fd);
    } finally { closeSync(fd); }
  },
  link: symlinkSync, readlink: readlinkSync, remove: unlinkSync,
  verify: paths => run('/usr/bin/systemd-analyze', ['verify', '--man=no', '--generators=no', ...paths]),
  unit(name) {
    const properties = 'LoadState,ActiveState,FragmentPath,NeedDaemonReload,DropInPaths,MainPID';
    return unitStatus(execute('/usr/bin/systemctl',
      ['--no-ask-password', 'show', '--all', '--property=' + properties, name]));
  },
  reload: () => ctl('daemon-reload'),
  start: name => ctl('start', name),
  stop(name) {
    ctl('stop', name);
    if (this.unit(name).ActiveState === 'failed') ctl('reset-failed', name);
  }
};
