import test from 'node:test';
import assert from 'node:assert/strict';
import {createPolicy} from './policy.mjs';
import {controls,localControl} from './control.mjs';
import {mkdtempSync,rmdirSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createConnection} from 'node:net';

test('独立控制入口只接受当前演练的批准号，撤回需匹配当前版本',()=>{
  let now=0;
  const execute=controls(createPolicy({now:()=>now}).control);
  const first=execute('test');
  const second=execute('test');
  assert.ok(second.checks.every(c=>c.ok));
  assert.throws(()=>execute('approve '+first.approval));
  now=61000;
  assert.throws(()=>execute('approve '+second.approval));
  assert.equal(execute('status').profile,'normal');
  const {approval}=execute('test');
  assert.equal(execute('approve '+approval).profile,'guarded');
  assert.throws(()=>execute('approve '+approval));
  assert.throws(()=>execute('undo 1'));
  assert.equal(execute('undo 2').profile,'normal');
  assert.deepEqual(execute('audit').map(e=>e.kind),['approved','manual-rollback']);
  assert.ok(!JSON.stringify(execute('audit')).includes(approval));
});

test('Linux 控制通道要求私有目录，拒绝非预设操作', {skip:process.platform==='win32'}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),'revive-control-'));
  const {control}=createPolicy();
  chmodSync(dir,0o755);
  await assert.rejects(localControl(dir,control));
  chmodSync(dir,0o700);
  const listener=await localControl(dir,control);
  t.after(async()=>{await new Promise(resolve=>listener.close(resolve));rmdirSync(dir)});
  async function call(cmd){
    const socket=createConnection(join(dir,'policy.sock'));
    socket.end(cmd);
    let raw='';
    for await(const chunk of socket)raw+=chunk;
    return JSON.parse(raw);
  }
  assert.equal((await call('status')).result.profile,'normal');
  assert.deepEqual(await call('unknown'),{ok:false});
  const plan=await call('test');
  assert.equal((await call('approve '+plan.result.approval)).result.version,2);
  assert.equal((await call('undo 2')).result.profile,'normal');
});
