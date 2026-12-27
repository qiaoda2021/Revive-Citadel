// Make a private archive only from the candidate and the reviewed Linux drill.
// No recursion in the project, no automatic re-pinning and no network calls.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const staging = 'Revive_Defense/staging/';
const tools = {
  'run.mjs': 'd116861c150ed8f7425b6a6f0ba9618ed5e7722856c98eabfd5688c53a3a1c03',
  'drill.mjs': '058894a81093788c2a1efcee50a634db2e2b3ef0f3388f70573d99f2540b0508',
  'candidate.json': '9384828bc957499826b9d55503e5bfb671602c778f821f5653f9effe57f29ca3',
  'baseline.json': '6b377a30991d13f7a4930b33943ae4c99e5265bdadda311386358db7eeba9655',
  'linux/front.conf': '5967fae25a72ec7b3622d7de04dc5851dfc98c5d1c2343c7f75b7154663af9a7',
  'linux/service.mjs': '02b1505a71d12917d84e6c070f354ee9861ec183667336746987d736a258b1d4',
  'linux/probe.mjs': 'ead0188710ed733098e302fa2ae73339048e82c6bc3d340179c9efc905509f58',
  'linux/storage.mjs': 'b057df8a195415d2cfb4cf30ce072218723b167a919fa6c949f6125a4995534b',
  'linux/run.sh': '8cb7861f696cafe28cdd588b90d21b570f356d20fc5a69d633a10eec7e2ae93a'
};
const runtimeTools = {
  'pack.mjs': '14cf4bf5fa9f55dc1789c7189ff66d580f5a4b782f4d7435a114c693a800aae4',
  'pack.test.mjs': 'f10a83371931a319a8f1369c32d06c125404b146585fe778e86a7c3f510a6ba0',
  'checkpoint_test.py': 'e204fdb738dd6833f22eff38fd3beecb24ee765724e4dcf729b038506469cb02'
};
const digest = data => createHash('sha256').update(data).digest('hex');
const output = process.argv[2];
if (process.argv.length !== 3 || !output.endsWith('.tgz'))
  throw Error('请指定尚不存在的 .tgz 输出文件');
const selected = new Map();
const runtime = 'Revive_Defense/runtime/';
for (const [base, entries] of [[staging,tools],[runtime,runtimeTools]]) for (const [name, expected] of Object.entries(entries)) {
  const path = join(root, base, name);
  const st = lstatSync(path);
  if (!st.isFile() || st.nlink !== 1 || st.size > 1024 * 1024) throw Error(name);
  const bytes = readFileSync(path);
  if (digest(bytes) !== expected) throw Error('验收工具摘要不符 ' + name);
  selected.set(base + name,bytes);
}
const { verify, isolated } = await import('../run.mjs');
for (const [name, data] of verify(root, true)) selected.set(name, data);
if (selected.size !== 50) throw Error('验收清单数量变化');
isolated(dir => {
  for (const [name, bytes] of selected) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive:true, mode:0o700 });
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
  }
  verify(dir,true);
  // Execute the verified copy using only candidate files and packaging tools.
  const release = join(dir, 'release.tgz');
  execFileSync(process.execPath, [join(dir,runtime,'pack.mjs'), release], {
    cwd:dir, windowsHide:true, timeout:30000
  });
  selected.set('release.tgz',readFileSync(release));
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot,'System32/tar.exe') : '/usr/bin/tar';
  const archive = execFileSync(tar,['-czf','-','--',...selected.keys()],
    {cwd:dir,windowsHide:true,timeout:15000,maxBuffer:2**20,
      env:process.platform==='win32' ? {SystemRoot:process.env.SystemRoot} : {PATH:'/usr/bin:/bin'}});
  writeFileSync(output, archive, { flag:'wx',mode:0o600 });
  console.log(selected.size,'files, SHA256',digest(archive));
});
