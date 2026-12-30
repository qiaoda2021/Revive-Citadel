import { createHash, randomBytes } from 'node:crypto';
import { posix } from 'node:path';

// These pins also bind the installer to the version that passed the release drill.
const release = '447e9105bcc0cfe91c6c808a85b76206da6f5f4e2310e2250221584a34c57ea3';
export const shopPin = '630bf324c420ea51a36eca418e86206812bf89946d05ac4aaaf3038c81eb56aa';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const roles = ['store', 'agent'];
const base = '/opt/revive-sites';
const systemd = '/etc/systemd/system';
const wants = systemd + '/multi-user.target.wants';

function check(ok) {
  if (!ok) throw Error('Installation check failed');
}

function context(site) {
  const { id, origin } = site;
  check(Object.keys(site).length === 2 && typeof id === 'string' && /^rv-[0-9a-f]{12}$/.test(id) &&
    typeof origin === 'string' && origin.startsWith('https://') && origin.length <= 260 &&
    new URL(origin).origin === origin && /\.[a-z]{2,63}$/.test(origin) &&
    origin.slice(8).split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)));
  const root = base + '/' + id;
  function role(name) {
    const account = id + '-' + name;
    const unit = 'revive-' + account + '.service';
    return { account, unit, template: root + '/units/' + unit, path: systemd + '/' + unit,
      link: wants + '/' + unit, state: '/var/lib/revive-' + account,
      pipe: '/run/revive-' + id + (name === 'store' ? '-origin' : '-entry') };
  }
  return { site: { id, origin }, root, shop: '/opt/revive-shops/' + id,
    master: '/etc/revive-shops/' + id + '/revive-ai', control: '/run/' + id + '-control',
    store: role('store'), agent: role('agent') };
}

// systemd manages the agent's private control directory. The two endpoint
// directories need a different group from the service's primary group.
// An isolated, fixed-argument helper only operates directly under /run.
const endpoint = `import grp, os, pwd, re, stat, sys

def require(condition):
    if not condition:
        raise RuntimeError("invalid private endpoint")

site, role, action = sys.argv[1:]
require(os.getuid() == 0 and re.fullmatch(r"rv-[0-9a-f]{12}", site))
require(role in ("store", "agent") and action in ("prepare", "cleanup"))
name = "revive-" + site + ("-origin" if role == "store" else "-entry")
uid = pwd.getpwnam(site + "-" + role).pw_uid
gid = grp.getgrnam(site + "-agent" if role == "store" else "www-data").gr_gid
require(uid > 0 and gid > 0 and uid != gid)
flags = os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW
base = os.open("/run", flags)
parent = os.fstat(base)
require(parent.st_uid == 0 and not parent.st_mode & 0o022)
created = False
if action == "prepare":
    try:
        os.mkdir(name, 0o700, dir_fd=base)
        created = True
    except FileExistsError:
        pass
try:
    pipe = os.open(name, flags, dir_fd=base)
except FileNotFoundError:
    sys.exit(0 if action == "cleanup" else 1)
if created:
    os.fchown(pipe, uid, gid)
    os.fchmod(pipe, 0o2710)
info = os.fstat(pipe)
require(info.st_uid == uid and info.st_gid == gid and stat.S_IMODE(info.st_mode) == 0o2710)
entries = os.listdir(pipe)
if entries:
    require(entries == ["http.sock"])
    entry = os.stat("http.sock", dir_fd=pipe, follow_symlinks=False)
    require(stat.S_ISSOCK(entry.st_mode) and entry.st_uid == uid and entry.st_gid == gid and entry.st_nlink == 1)
    if action == "cleanup":
        # A crash can leave the socket name behind. Never remove a live endpoint
        # or an entry that changed while checking the private directory.
        import errno, socket
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as probe:
            probe.settimeout(1.0)
            require(probe.connect_ex("/run/" + name + "/http.sock") == errno.ECONNREFUSED)
        current = os.stat("http.sock", dir_fd=pipe, follow_symlinks=False)
        require(os.path.samestat(entry, current) and current.st_nlink == 1)
        os.unlink("http.sock", dir_fd=pipe)
if action == "cleanup":
    require(os.path.samestat(info, os.stat(name, dir_fd=base, follow_symlinks=False)))
    os.rmdir(name, dir_fd=base)
`;

function service(ctx, role, tag) {
  const { unit, account, state, pipe } = ctx[role];
  const { root, site, shop, control, master } = ctx;
  const store = role === 'store';
  const helper = '+/usr/bin/python3 -IB ' + root + '/units/endpoint.py ' + site.id + ' ' + role;
  const runtime = store ? pipe : pipe + ':' + control;
  return [
    '# Revive ' + release + ' ' + tag, '[Unit]', 'Description=Revive ' + unit,
    ...(store ? [] : ['After=' + ctx.store.unit, 'Wants=' + ctx.store.unit]),
    'StartLimitIntervalSec=120', 'StartLimitBurst=4', '', '[Service]',
    'Type=exec', 'User=' + account, 'Group=' + account,
    'WorkingDirectory=' + (store ? shop : root), 'UMask=0077',
    ...(store ? [] : ['RuntimeDirectory=' + control.slice(5), 'RuntimeDirectoryMode=0700']),
    'ExecStartPre=' + helper + ' prepare', 'ExecStopPost=' + helper + ' cleanup',
    'LoadCredential=site:' + root + '/credentials/site',
    'LoadCredential=link:' + root + '/credentials/link',
    store ? 'LoadCredential=revive-ai:' + master : 'LoadCredential=front:' + root + '/credentials/front',
    'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'PrivateTmp=yes',
    'PrivateDevices=yes', 'ProtectKernelTunables=yes', 'ProtectControlGroups=yes',
    'ProtectProc=invisible', 'RestrictSUIDSGID=yes', 'CapabilityBoundingSet=',
    'RestrictAddressFamilies=AF_UNIX' + (store ? ' AF_INET AF_INET6 AF_NETLINK' : ''),
    'ReadWritePaths=' + state + ' -' + pipe, 'InaccessiblePaths=' + root + '/credentials ' +
      (store ? ctx.agent.state : ctx.store.state + ' ' + shop),
    'UnsetEnvironment=NODE_OPTIONS NODE_PATH REVIVE_AI_KEY REVIVE_AI_URL REVIVE_AI_MODEL',
    'ExecStart=/usr/bin/flock --no-fork -n -E 73 ' + state + ' /usr/bin/env STATE_DIRECTORY=' + state +
      ' RUNTIME_DIRECTORY=' + runtime + (store ? ' REVIVE_DATA=' + state + ' REVIVE_ORIGIN=' + site.origin : '') +
      ' /opt/revive/node ' + root + '/runtime/start.mjs ' + role,
    'Restart=on-failure', 'RestartSec=3', 'TimeoutStopSec=65', '', '[Install]',
    'WantedBy=multi-user.target', ''
  ].join('\n');
}

export function nginxConfig(site) { return nginx(context(site)); }

function nginx(ctx) {
  const host = ctx.site.origin.slice(8);
  const scope = '    if ($scheme != https) { return 403; }\n    if ($host != ' + host + ') { return 403; }';
  const pass = [
    scope, '    client_max_body_size 100000;',
    '    proxy_pass http://unix:' + ctx.agent.pipe + '/http.sock;',
    '    proxy_set_header Host ' + host + ';',
    '    proxy_set_header X-Real-IP $remote_addr;',
    '    proxy_set_header X-Forwarded-Proto https;',
    '    proxy_set_header X-Forwarded-For "";', '    proxy_set_header X-Revive-Link "";',
    '    include ' + ctx.root + '/credentials/proxy.conf;',
    '    proxy_hide_header X-Revive-Site;',
    '    add_header X-Revive-Site ' + ctx.site.id + ' always;',
    '    proxy_connect_timeout 3s;', '    proxy_read_timeout 30s;',
    '    proxy_next_upstream off;', '    proxy_cache off;', '    proxy_intercept_errors off;'
  ].join('\n');
  return [
    '# Include only in the dedicated HTTPS server for ' + host + '.',
    'location ^~ /revive/security/ {', scope,
    '    if ($uri !~ ^/revive/security/(index\\.html|app\\.(js|css))?$) { return 404; }',
    '    alias ' + ctx.root + '/console/;', '    index index.html;', '    autoindex off;',
    '    limit_except GET { deny all; }', '    types { text/html html; text/css css; text/javascript js; }',
    '    charset utf-8;', '    add_header Cache-Control no-store always;',
    '    add_header X-Content-Type-Options nosniff always;',
    '    add_header Referrer-Policy no-referrer always;',
    '    add_header Content-Security-Policy "default-src \'none\'; script-src \'self\'; style-src \'self\'; connect-src \'self\'; frame-ancestors \'none\'; base-uri \'none\'; form-action \'none\'" always;',
    '}', 'location ^~ /api/revive/ {', pass, '}',
    'location ~ ^/revive(/|\\.html|/app\\.(js|css))?$ {', pass, '}', ''
  ].join('\n');
}

function directory(host, path, traversable = false) {
  check(posix.isAbsolute(path) && posix.normalize(path) === path);
  let parent = '';
  for (const part of path.slice(1).split('/')) {
    parent += '/' + part;
    const stat = host.stat(parent);
    check(stat?.isDirectory() && stat.uid === 0 && !(stat.mode & 0o022) &&
      (!traversable || (stat.mode & 1)));
  }
}

function trusted(host, path, mode) {
  const stat = host.stat(path);
  check(stat?.isFile() && stat.uid === 0 && stat.nlink === 1 && stat.size <= 2 ** 20 &&
    !(stat.mode & 0o022) && (!mode || (stat.mode & 0o7777) === mode));
  return host.read(path);
}

function runtime(host, source) {
  directory(host, source);
  const manifest = trusted(host, source + '/SHA256SUMS');
  check(sha(manifest) === release);
  const files = new Map([['SHA256SUMS', manifest]]);
  for (const line of manifest.toString().trimEnd().split('\n')) {
    const [expected, name] = line.split('  ');
    const path = source + '/' + name;
    directory(host, posix.dirname(path));
    const data = trusted(host, path);
    check(sha(data) === expected);
    files.set(name, data);
  }
  return files;
}

function shop(host, ctx) {
  directory(host, ctx.shop, true);
  const names = ['app.css', 'app.js', 'auth.mjs', 'checks.mjs', 'guard.mjs',
    'index.html', 'server.mjs', 'settings.mjs', 'shop.mjs'];
  check(sha(names.map(name => {
    const path = ctx.shop + '/' + name;
    check(host.stat(path)?.mode & 4);
    return sha(trusted(host, path)) + '  ' + name + '\n';
  }).join('')) === shopPin);
  directory(host, posix.dirname(ctx.master));
  const key = host.stat(ctx.master);
  check(key?.isFile() && key.nlink === 1 && key.uid === 0 && key.gid === 0 &&
    (key.mode & 0o7777) === 0o600 && key.size === 32);
}

function accounts(host, ctx) {
  for (const role of roles) Object.assign(ctx[role], host.account(ctx[role].account));
  const nginx = host.account('www-data');
  for (const key of ['uid', 'gid']) check(new Set([ctx.store[key], ctx.agent[key], nginx[key]]).size === 3);
  ctx.store.peer = ctx.agent.gid;
  ctx.agent.peer = nginx.gid;
  for (const role of roles) check(ctx[role].uid !== ctx[role].peer);
}

function state(host, ctx, offline) {
  directory(host, '/var/lib', true);
  for (const role of roles) {
    const { state, uid } = ctx[role];
    const dir = host.stat(state);
    const name = role === 'store' ? 'store.sqlite' : 'defense.sqlite';
    check(dir?.isDirectory() && dir.uid === uid && (dir.mode & 0o7777) === 0o700);
    const db = host.stat(state + '/' + name);
    check(db?.isFile() && db.uid === uid && (db.mode & 0o7777) === 0o600 && db.nlink === 1 && db.size > 0);
    check(!host.stat(state + (role === 'store' ? '/defense.sqlite' : '/store.sqlite')) &&
      !host.stat(state + '/setup.key'));
    if (offline) for (const suffix of ['-wal', '-shm', '-journal']) check(!host.stat(state + '/' + name + suffix));
  }
}

function prepare(host, ctx, files, managed) {
  if (!host.stat(base)) host.mkdir(base, 0o755);
  directory(host, base, true);
  const { root } = ctx;
  host.mkdir(root, 0o755);
  for (const dir of ['runtime', 'console', 'advisor', 'onboarding', 'standalone', 'units', 'credentials'])
    host.mkdir(root + '/' + dir, dir === 'credentials' ? 0o700 : 0o755);
  for (const [name, data] of files) host.write(root + '/' + name, data, 0o444);
  const key = () => randomBytes(32).toString('base64url');
  const link = key(), front = key();
  check(front !== link);
  const credentials = root + '/credentials/';
  host.write(credentials + 'approval-state', JSON.stringify({ generation: 0, open: managed }), 0o600);
  host.write(credentials + 'site', JSON.stringify(ctx.site), 0o600);
  host.write(credentials + 'link', link, 0o600);
  host.write(credentials + 'front', front, 0o600);
  host.write(credentials + 'proxy.conf', proxyHeader(front), 0o600);
  host.write(root + '/nginx.conf', nginx(ctx), 0o600);
  host.write(root + '/units/endpoint.py', endpoint, 0o444);
  for (const role of roles) host.write(ctx[role].template, service(ctx, role, sha(link)), 0o644);
}

const proxyHeader = front => 'proxy_set_header X-Revive-Proxy "' + front + '";\n';

function installed(host, ctx, files) {
  const { root } = ctx;
  directory(host, root, true);
  directory(host, root + '/units', true);
  directory(host, root + '/credentials');
  check((host.stat(root + '/credentials').mode & 0o7777) === 0o700);
  const secret = name => trusted(host, root + '/credentials/' + name, 0o600).toString();
  const { generation, open } = JSON.parse(secret('approval-state'));
  check(Number.isSafeInteger(generation) && generation >= 0 && typeof open === 'boolean');
  ctx.approval = { generation, open };
  const link = secret('link'), front = secret('front');
  check([link, front].every(key => /^[\w-]{43}$/.test(key)) && link !== front &&
    secret('site') === JSON.stringify(ctx.site) && secret('proxy.conf') === proxyHeader(front));
  for (const [name, bytes] of files) {
    const path = root + '/' + name;
    directory(host, posix.dirname(path), true);
    check(trusted(host, path, 0o444).equals(bytes));
  }
  check(trusted(host, root + '/nginx.conf', 0o600).toString() === nginx(ctx));
  check(trusted(host, root + '/units/endpoint.py', 0o444).toString() === endpoint);
  for (const role of roles) {
    const item = ctx[role];
    item.content = service(ctx, role, sha(link));
    check(trusted(host, item.template, 0o644).toString() === item.content);
  }
  return front;
}

function owned(host, item) {
  check(item.content && trusted(host, item.path, 0o644).toString() === item.content);
  const link = host.stat(item.link);
  if (link) check(link.isSymbolicLink() && link.uid === 0 && host.readlink(item.link) === item.path);
  return Boolean(link);
}

function loaded(host, item) {
  const unit = host.unit(item.unit);
  check(unit.LoadState === 'loaded' && unit.FragmentPath === item.path && !unit.DropInPaths &&
    unit.NeedDaemonReload === 'no');
  return unit;
}

function absent(host, item) {
  const unit = host.unit(item.unit);
  check(!host.stat(item.path) && !host.stat(item.link) && !host.stat(item.path + '.d') &&
    unit.LoadState === 'not-found' && unit.ActiveState === 'inactive' && !unit.DropInPaths &&
    !unit.FragmentPath && !host.stat(item.pipe));
}

function running(host, ctx) {
  for (const role of roles) {
    const item = ctx[role];
    check(owned(host, item));
    const unit = loaded(host, item);
    check(unit.ActiveState === 'active' && Number(unit.MainPID) > 0);
  }
}

// Check both registrations before stopping either one. In particular a unit
// from another package, a shadowing file or a drop-in must not be stopped.
function withdraw(host, ctx, items) {
  for (const item of items) {
    owned(host, item);
    loaded(host, item);
  }
  for (const item of items.toReversed()) {
    const { ActiveState } = loaded(host, item);
    if (ActiveState !== 'inactive') host.stop(item.unit);
    const stopped = loaded(host, item);
    check(stopped.ActiveState === 'inactive' && stopped.MainPID === '0');
  }
  // Check from the host after systemd has released the process mount namespace.
  // Retain the registered units for a retry if a foreign or live entry remains.
  for (const role of roles) {
    const item = ctx[role];
    if (items.includes(item) && host.stat(item.pipe)) {
      owned(host, item);
      const script = ctx.root + '/units/endpoint.py';
      check(trusted(host, script, 0o444).toString() === endpoint);
      host.cleanup(script, ctx.site.id, role);
      check(!host.stat(item.pipe));
    }
  }
  for (const item of items.toReversed()) {
    if (owned(host, item)) host.remove(item.link);
    host.remove(item.path);
  }
  if (items.length) host.reload();
}

async function enable(host, ctx, front) {
  const items = [];
  try {
    for (const role of roles) {
      const item = ctx[role];
      host.write(item.path, item.content, 0o644);
      items.push(item);
    }
    host.reload();
    for (const item of items) {
      owned(host, item);
      check(loaded(host, item).ActiveState === 'inactive');
    }
    for (const item of items) {
      check(!owned(host, item));
      check(loaded(host, item).ActiveState === 'inactive');
      host.start(item.unit);
    }
    await host.probe(ctx, front);
    // Exclusive symlinks implement exactly this pair's WantedBy directives.
    // No --force, enable of unrelated units, or traffic switch.
    for (const item of items) host.link(item.path, item.link);
    host.reload();
    running(host, ctx);
  } catch (error) {
    if (items.length) {
      host.reload();
      withdraw(host, ctx, items);
    }
    throw error;
  }
}

export function workflow(host, requireMaintenance) {
  async function run(action, options) {
    let unlock, title = '服务器与安装包';
    const checks = [];
    const pass = detail => checks.push({ title, detail, passed: true });
    try {
      const ctx = context(options.site);
      host.platform(action);
      directory(host, '/opt', true);
      directory(host, '/run', true);
      directory(host, wants);
      unlock = host.directoryLock('/opt');
      if (action === 'doctor') {
        title = '店铺、服务账号与数据库目录';
        directory(host, '/opt/revive', true);
        accounts(host, ctx);
        shop(host, ctx);
        state(host, ctx, false);
        pass('已核对专用账号、店铺代码、原密钥属性和双库权限。未打开业务库。');
        title = '待安装版本';
        runtime(host, options.source);
        pass('安装包匹配。安装时会重新检查写入锁、数据完整性和服务状态。');
        return { ok: true, checks };
      }
      const files = runtime(host, options.source);
      pass('已核对本机系统、站点格式和安装包文件。');
      title = '已安装版本和单元归属';
      if (host.stat(base)) directory(host, base, true);
      const exists = Boolean(host.stat(ctx.root));
      const front = exists ? installed(host, ctx, files) : undefined;
      const items = roles.map(role => ctx[role]);
      const registered = items.filter(item => host.stat(item.path));
      for (const item of items) {
        if (registered.includes(item)) owned(host, item);
        else absent(host, item);
      }
      // This state lives with the installed service, not the unpacked CLI.
      // Close the current generation before shutdown, including interrupted retries.
      const saveGeneration = (generation, open) => {
        check(Number.isSafeInteger(generation) && generation >= 0);
        host.replace(ctx.root + '/credentials/approval-state', JSON.stringify({ generation, open }));
        ctx.approval = { generation, open };
      };
      if (!exists && options.generation !== undefined && options.generation !== 0)
        return { ok: false, revoked: true, checks };
      if (exists && (action === 'activate' || options.active || options.generation !== undefined)) {
        const { generation, open } = ctx.approval;
        if (options.generation !== undefined ? options.generation !== generation : open || generation !== 0)
          return { ok: false, revoked: true, checks };
        // Persist acceptance before deployment can be interrupted between
        // install and activate. A subsequent withdrawal closes this generation.
        if (!open && options.generation !== undefined && ['install', 'activate'].includes(action))
          saveGeneration(generation, true);
      }
      if (action === 'rollback') {
        check(exists);
        const { generation, open } = ctx.approval;
        if (options.failedStart) {
          // Only undo this deploy's new units. Keep the approval for a retry.
          check(open && generation === options.generation && registered.length === 2);
          await requireMaintenance(ctx.site);
        } else if (options.managed) {
          check(open || generation > 0);
          // pauseIngress released its lock. Recheck before revoking or stopping.
          title = '停服前核对三路维护入口';
          await requireMaintenance(ctx.site);
          title = '解除本站双服务';
          if (open) saveGeneration(generation + 1, false);
        } else check(!open && generation === 0);
        withdraw(host, ctx, registered);
        for (const item of items) absent(host, item);
        check(!host.stat(ctx.control));
        if (options.managed) {
          // A stop can take time. Do not attest to a stale maintenance check.
          title = '撤回签收前核对三路维护入口';
          await requireMaintenance(ctx.site);
          pass('会话接口、工作台和控制台均已进入本站维护状态。');
          title = '解除本站双服务';
        }
        pass('本站单元已解除，保留站点配置、凭据和两个数据库。');
        return { ok: true, checks, revokedGeneration: options.managed ? ctx.approval.generation - 1 : undefined };
      }
      check(action !== 'activate' || (exists && options.persist === true));
      const active = registered.length === 2;
      if (active) running(host, ctx);
      else check(!registered.length && !host.stat(ctx.control) && !options.active);
      pass(active ? '两项服务均已按本站版本启用。' : '服务名称和运行目录未被占用。');
      title = '本地工具和专用系统账号';
      directory(host, '/opt/revive', true);
      host.prerequisites();
      accounts(host, ctx);
      pass('已核对系统工具、店铺、代理和入口账号。');
      title = '店铺版本与模型主密钥文件';
      shop(host, ctx);
      pass('九项店铺文件与支持版本一致，原主密钥文件权限和长度符合要求。');
      title = '业务库与事件库';
      state(host, ctx, !active);
      if (!active) host.offline(ctx.store.state, ctx.agent.state, options.source + '/runtime/checkpoint.py');
      pass(active ? '已核对运行中的两个独立状态目录和数据库权限。' :
        '两个库通过离线检查，店主已初始化。');
      title = '安装目录、凭据和服务模板';
      if (action === 'install' && !exists) {
        prepare(host, ctx, files, options.generation !== undefined);
        installed(host, ctx, files);
      }
      if (exists || action === 'install') {
        host.verify(items.map(item => item.template));
        pass('已核对本站目录、服务模板与 Nginx 片段。原入口未自动调整。');
      }
      if (active || action === 'activate') {
        title = '独立服务与私有连接';
        if (!active) {
          if (options.generation !== undefined) {
            title = '启动前核对本机 HTTPS 维护入口';
            await requireMaintenance(ctx.site);
            pass('已确认工作台、控制台和会话接口均在本站维护中。');
            title = '独立服务与私有连接';
          }
          // enable checks running inside its own cleanup boundary. Further
          // checks belong to deploy's inspect, which knows this pair is new.
          await enable(host, ctx, front);
        } else {
          await host.probe(ctx, front);
          running(host, ctx);
        }
        pass('本站双服务已启用，私有链路返回正常访客会话。');
      }
      return { ok: true, checks, started: action === 'activate' && !active };
    } catch {
      checks.push({ title, detail: '核验未完成。请按安装说明检查本机状态，保持入口不变。', passed: false });
      return { ok: false, checks };
    } finally { unlock?.(); }
  }
  return Object.fromEntries(['doctor', 'install', 'inspect', 'activate', 'rollback']
    .map(action => [action, args => run(action, args)]));
}
