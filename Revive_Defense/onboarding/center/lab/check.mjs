import {readFileSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {managedScope,readReceipt,verifyApproval} from '../proof.mjs';

const home='/root/revive-ci', directories=[join(home,'kit'),join(home,'kit-1')];
function privateBytes(path,limit=32768){
  const st=lstatSync(path);
  if(!st.isFile()||st.uid!==0||st.gid!==0||st.nlink!==1||(st.mode&0o7777)!==0o600||
    !st.size||st.size>limit)throw Error('Invalid private file');
  return readFileSync(path);
}
function check(){
  const directory=process.argv[2], generation=directories.indexOf(directory);
  if(process.platform!=='linux'||process.getuid()!==0||process.argv.length!==3||
    generation<0||realpathSync(directory)!==directory)throw Error('CI fixture required');
  for(const path of [home,directory]){
    const st=lstatSync(path);
    if(!st.isDirectory()||st.uid!==0||(st.mode&0o7777)!==0o700)throw Error('Invalid private directory');
  }
  const file=name=>privateBytes(join(directory,name+'.json'));
  const bindingBytes=file('binding');
  if(generation===1&&!bindingBytes.equals(privateBytes(join(directories[0],'binding.json'))))
    throw Error('Binding changed between approvals');
  const binding=JSON.parse(bindingBytes),approval=JSON.parse(file('approval'));
  if(binding.site.id!=='rv-abcdef012345'||binding.site.origin!=='https://shop.revive.example.edu')
    throw Error('Wrong site');
  verifyApproval(binding,approval,Date.now(),managedScope);
  if(approval.body.generation!==generation)throw Error('Wrong approval generation');
  for(const kind of ['ready','active','withdrawn']){
    if(kind==='withdrawn'&&!existsSync(join(directory,'withdrawn.json')))continue;
    const bytes=file(kind);
    // Exact framing catches stray diagnostics, padding and trailing lines.
    const frame=privateBytes(join(directory,kind+'.frame'),44000);
    if(!frame.equals(Buffer.from('REVIVE1 '+bytes.toString('base64url')+'\n','ascii')))
      throw Error('Report mismatch');
    const checks=readReceipt(binding,bytes.toString('utf8'),kind,approval);
    if(kind==='active'&&!checks.some(item=>item.title==='本机 HTTPS 入口'))throw Error('Missing TLS check');
  }
}
try{check()}catch{
  // JSON parser exceptions can include parts of the input.
  console.error('Private report or receipt check failed.');
  process.exitCode=1;
}
