// Make a private archive only from the candidate and the reviewed Linux drill.
// No recursion in the project, no automatic re-pinning and no network calls.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

const root = resolve(import.meta.dirname, '../../..');
const staging = 'Revive_Defense/staging/';
const tools = {
  'run.mjs': '8d5492f8a79c1c179455b762b304ba0a5871a8741399f98b4bf7c6804b9e3a5f',
  'drill.mjs': '058894a81093788c2a1efcee50a634db2e2b3ef0f3388f70573d99f2540b0508',
  'candidate.json': 'a19c92e7db0c8480bf7f748a64fde2596c6a6cd8baf330937aed416fc5c0d625',
  'baseline.json': '6b377a30991d13f7a4930b33943ae4c99e5265bdadda311386358db7eeba9655',
  'linux/front.conf': '79e0af1aba09765a385db38109497e8c55ca253482df099ce6a2001031bcd83f',
  'linux/service.mjs': 'baf7748e0326a2f9ddd2b71c3f964f435bfae95f7b0552150552876c5fbd38b6',
  'linux/probe.mjs': '371d3a10a872550bfd69c53f11cfdd9a097b52d626818717b993da718d40f49a',
  'linux/storage.mjs': 'b057df8a195415d2cfb4cf30ce072218723b167a919fa6c949f6125a4995534b',
  'linux/run.sh': 'b038afefaeba0efdca3bb1203e28c08762cfd48ce40b2c16534ed3091029da70'
};
const digest = data => createHash('sha256').update(data).digest('hex');
const output = process.argv[2];
if (process.argv.length !== 3 || !output.endsWith('.tgz'))
  throw Error('请指定尚不存在的 .tgz 输出文件');
const selected = new Map();
for (const [name, expected] of Object.entries(tools)) {
  const path = join(root, staging, name);
  const st = lstatSync(path);
  if (!st.isFile() || st.nlink !== 1 || st.size > 1024 * 1024) throw Error(name);
  const bytes = readFileSync(path);
  if (digest(bytes) !== expected) throw Error('验收工具摘要不符 ' + name);
  selected.set(staging + name,bytes);
}
const { verify, isolated } = await import('../run.mjs');
for (const [name, data] of verify(root, true)) selected.set(name, data);
if (selected.size !== 41) throw Error('验收清单数量变化');
isolated(dir => {
  for (const [name, bytes] of selected) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive:true, mode:0o700 });
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
  }
  verify(dir,true);
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot,'System32/tar.exe') : '/usr/bin/tar';
  const archive = execFileSync(tar,['-czf','-','--',...selected.keys()],
    {cwd:dir,windowsHide:true,timeout:15000,maxBuffer:2**20,
      env:process.platform==='win32' ? {SystemRoot:process.env.SystemRoot} : {PATH:'/usr/bin:/bin'}});
  writeFileSync(output, archive, { flag:'wx',mode:0o600 });
  console.log(selected.size,'files, SHA256',digest(archive));
});
