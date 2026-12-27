import {readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {managedScope,readReceipt,verifyApproval} from '../proof.mjs';

const [directory]=process.argv.slice(2);
if(process.platform!=='linux'||process.getuid()!==0||!resolve(directory).startsWith('/root/revive-ci/'))
  throw Error('CI fixture required');
const file=name=>readFileSync(join(directory,name+'.json'),'utf8');
const binding=JSON.parse(file('binding')),approval=JSON.parse(file('approval'));
if(binding.site.id!=='rv-abcdef012345'||binding.site.origin!=='https://shop.revive.example.edu')
  throw Error('Wrong site');
verifyApproval(binding,approval,Date.now(),managedScope);
for(const kind of ['ready','active','withdrawn']){
  if(kind==='withdrawn'&&!existsSync(join(directory,'withdrawn.json')))continue;
  const checks=readReceipt(binding,file(kind),kind,approval);
  if(kind==='active'&&!checks.some(item=>item.title==='本机 HTTPS 入口'))throw Error('Missing TLS check');
  console.log('Verified '+kind+' receipt ('+checks.length+' checks)');
}
