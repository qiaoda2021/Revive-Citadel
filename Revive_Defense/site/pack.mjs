// Only the site proxy, its owner view, and fixed local samples.
// Never traverse the operator's website or copy a configured site/key file.
import {createHash} from 'node:crypto';
import {dirname,isAbsolute,join,parse,resolve,sep} from 'node:path';
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';

const root = resolve(import.meta.dirname,'../..');
const files = ['SiteCheck.cmd', 'ApiCheck.cmd', ...[
  'policy.mjs', 'standalone/https-origin.mjs', 'onboarding/profile.mjs',
  'onboarding/sites/contract.mjs', 'onboarding/sites/static.mjs',
  'onboarding/sites/samples/pages.json', 'onboarding/sites/samples/public/index.html',
  'onboarding/sites/samples/public/about.html', 'onboarding/sites/samples/public/assets/site.css',
  'site/README.md', 'site/pack.mjs', 'site/start.mjs', 'site/trial.mjs',
  'site/gateway.mjs', 'site/server.mjs', 'site/records.mjs',
  'site/dynamic.mjs', 'site/exchange.mjs', 'site/dynamic-trial.mjs', 'site/dynamic.example.json', 'site/API.md',
  'site/console/index.html','site/console/app.css','site/console/app.js'
].map(path => 'Revive_Defense/' + path)];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function directory(path) {
  let pos = parse(path).root;
  if (process.platform === 'win32' && !/^[a-z]:\\$/i.test(pos)) throw Error();
  for (const part of path.slice(pos.length).split(sep).filter(Boolean)) {
    pos = join(pos,part);
    if (!lstatSync(pos).isDirectory()) throw Error();
  }
}

function read(base,name) {
  const path = join(base,name);
  directory(dirname(path));
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || !stat.size ||
      stat.size > (name === 'runtime/node.exe' ? 160 : 1) * 2**20) throw Error();
  return readFileSync(path);
}

// SHA256SUMS detects missing or mixed files. Trust the distribution source
// separately. A checksum file never supplies names or executable paths.
export function verifyBundle(base = root) {
  const present = name => lstatSync(join(base,name),{throwIfNoEntry:false});
  const runtime = present('runtime');
  if (!runtime && !present('SHA256SUMS')) {
    read(base,'Revive_Defense/ready/portable.ps1');
    return;
  }
  const names = runtime ? [...files,'runtime/node.exe','runtime/LICENSE'] : files;
  const sums = names.map(name => sha(read(base,name)) + '  ' + name + '\n').join('');
  if (!read(base,'SHA256SUMS').equals(Buffer.from(sums))) throw Error();
}

export function stageSite(destination) {
  if (!isAbsolute(destination) || !process.version.startsWith('v24.')) throw Error();
  const output = resolve(destination);
  directory(dirname(output));
  mkdirSync(output,{mode:0o700});
  let sums = '';
  for (const name of files) {
    const path = join(output,name);
    const bytes = read(root,name);
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
    sums += sha(bytes) + '  ' + name + '\n';
  }
  writeFileSync(join(output,'SHA256SUMS'),sums,{flag:'wx',mode:0o600});
  verifyBundle(output);
  return {files:files.length,manifestSHA256:sha(sums)};
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(stageSite(process.argv[2])));
  } catch {
    console.error('请使用受信任的完整副本和全新的本机绝对路径。');
    process.exitCode = 1;
  }
}
