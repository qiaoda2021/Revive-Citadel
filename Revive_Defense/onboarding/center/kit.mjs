import {execFileSync} from 'node:child_process';
import {join,dirname,resolve} from 'node:path';
import {lstatSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {isolated,verify} from '../../staging/run.mjs';
import {digest,release,validateBinding} from './proof.mjs';

const here=import.meta.dirname;
const root=resolve(here,'../../..');
const windows=process.platform==='win32';
const tar=windows?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
const assets=['connect.mjs','proof.mjs','linux/index.mjs','linux/system.mjs','linux/install.mjs','linux/ingress.mjs','linux/doctor.mjs','linux/README.md'];
const options={windowsHide:true,timeout:30000,maxBuffer:2**20,
  env:windows?{SystemRoot:process.env.SystemRoot}:{PATH:'/usr/bin:/bin'}};

// Earlier vaults have no installer revision. Read only fixed entries to stdout,
// never execute the saved CLI or unpack the archive into the workspace.
function savedText(bytes,name){
  return execFileSync(tar,['-xOzf','-','--',name],{...options,input:bytes}).toString('utf8');
}
export function supportsGuided(bytes){
  const cli=savedText(bytes,'connect.mjs');
  return ['doctor','deploy','withdraw','--report'].every(command=>cli.includes("'"+command+"'"));
}

// A printable handover for the administrator, separate from the secret kit.
export function guide({id,origin},kit,bytes){
  const template=bytes?savedText(bytes,'linux/README.md'):readFileSync(join(here,'linux/README.md'),'utf8');
  const intro=[
    '# Revive 管理员接入清单', '',
    '店铺域名为 '+origin+'，站点编号为 '+id+'。',
    kit?'安装包 '+kit.file+' 的 SHA-256 为 '+kit.sha256+'。':'生成安装包后请重新下载此清单，单独核对安装包摘要。',
    '', '## 开始维护前', '',
    '- [ ] 确认本店符合下方准备表，服务器与店主电脑已校时。',
    '- [ ] 确认有可恢复的备份、原入口配置和恢复负责人。先在隔离环境验证。',
    '- [ ] 与店主约定维护时间。准备接收安装收据、签发批准文件，再检查入口。',
    '- [ ] 使用受控通道交接文件。店主无需提供任何登录密码。', ''
  ];
  return Buffer.from(intro.join('\n')+'\n'+template.replaceAll('<id>',id));
}

// No recursive copies or submitted paths. The staged runtime and its internal
// manifest must match the same release that was launched in Linux rehearsal.
export function buildKit(binding){
  validateBinding(binding);
  const verified=verify(root,true);
  return isolated(dir=>{
    const output=join(dir,'runtime.tgz');
    const pack=resolve(here,'../../runtime/pack.mjs');
    if(digest(readFileSync(pack))!=='14cf4bf5fa9f55dc1789c7189ff66d580f5a4b782f4d7435a114c693a800aae4')
      throw Error('运行包工具已变化');
    execFileSync(process.execPath,[pack,output],{...options,env:{...options.env,TEMP:dir,TMP:dir,TMPDIR:dir}});
    const get=name=>execFileSync(tar,['-xOzf',output,'--',name],options);
    const checks=get('SHA256SUMS');
    if(digest(checks)!==release)throw Error('运行包版本与接入中心不一致');
    const names=[];
    const put=(name,data)=>{
      const file=join(dir,name);
      mkdirSync(dirname(file),{recursive:true,mode:0o700});
      writeFileSync(file,data,{flag:'wx',mode:0o600});
      names.push(name);
    };
    put('runtime/SHA256SUMS',checks);
    for(const entry of checks.toString().trimEnd().split('\n')){
      const [hash,name]=entry.split('  ');
      const original=verified.get('Revive_Defense/'+name);
      if(!original)throw Error('未批准的运行文件');
      const data=name==='console/index.html'?Buffer.from(original.toString().replaceAll('"/revive/app.', '"/revive/security/app.')):original;
      if(digest(data)!==hash)throw Error('运行文件变化');
      put('runtime/'+name,data);
    }
    for(const name of assets){
      const path=join(here,name);
      const info=lstatSync(path);
      if(!info.isFile()||info.nlink!==1||info.size>131072||!lstatSync(dirname(path)).isDirectory())
        throw Error('安装文件无效');
      put(name,readFileSync(path));
    }
    put('binding.json',JSON.stringify(binding));
    const owner=windows?['--uid','0','--gid','0','--uname','root','--gname','root']:['--owner=0','--group=0'];
    return execFileSync(tar,['-czf','-','--format=ustar',...owner,'--',...names],{...options,cwd:dir});
  });
}
