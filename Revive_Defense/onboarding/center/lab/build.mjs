// CI only. No DNS, shop files, databases or credentials are supplied by the runner.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {observe} from '../dna/index.mjs';
import {buildKit} from '../kit.mjs';
import {newBinding,approve,managedScope} from '../proof.mjs';

if(process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='linux'||process.getuid()===0||
   process.env.RUNNER_TEMP!=='/home/runner/work/_temp')throw Error('Ephemeral runner required');
process.umask(0o077);
const dir=join(process.env.RUNNER_TEMP,'revive-lab-kit');
mkdirSync(dir,{mode:0o700});
const site={id:'rv-abcdef012345',origin:'https://shop.revive.example.edu'};
const {privateKey,binding}=newBinding(site);
const dna=await observe(site);
if(!dna.ok||dna.checks!==21)throw Error('Business rehearsal failed');
writeFileSync(join(dir,'kit.tgz'),buildKit(binding),{mode:0o600,flag:'wx'});
// Generate both synthetic approvals here so the signing key never leaves this
// process. The runner supplies generation 1 only after verifying withdrawal 0.
for(const [generation,name] of ['approval.json','approval-1.json'].entries()){
  const approval=approve(binding,privateKey,dna,Date.now(),managedScope,generation);
  writeFileSync(join(dir,name),JSON.stringify(approval),{mode:0o600,flag:'wx'});
}
console.log('Isolated package prepared with temporary keys and five checked rules.');
