// Local release staging. No directory walks, user databases or vaults.
// Keep the server-side delivery distinct from the owner's desktop program.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {dirname,isAbsolute,join,parse,resolve,sep} from 'node:path';
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {isolated,verify} from '../staging/run.mjs';
import {shopPin} from '../onboarding/center/linux/install.mjs';

const root=resolve(import.meta.dirname,'../..');
const sha=data=>createHash('sha256').update(data).digest('hex');
const windows=process.platform==='win32';
const tar=windows?join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
const support=[
  'ready/start.mjs','ready/check.mjs','ready/workspace.mjs','ready/README.md',
  'staging/run.mjs','staging/baseline.json','staging/candidate.json','runtime/pack.mjs',
  'onboarding/compatibility.mjs','onboarding/stationery.mjs','onboarding/trial.mjs',
  ...['contract.mjs','lab.mjs','node.mjs','static.mjs','samples/node.json','samples/pages.json',
    'samples/public/index.html','samples/public/about.html','samples/public/assets/site.css',
    'README.md','evidence/desktop.png','evidence/mobile.png'].map(name=>'onboarding/sites/'+name),
  ...['connect.mjs','demo.mjs','kit.mjs','proof.mjs','receive.mjs','server.mjs','state.mjs','vault.mjs',
    'dna/archive.mjs','dna/blueprint.mjs','dna/index.mjs','dna/revive-schema.mjs',
    'dna/samples/books.json','dna/samples/paper.json','dna/README.md',
    'linux/index.mjs','linux/doctor.mjs','linux/system.mjs','linux/install.mjs','linux/ingress.mjs','linux/README.md',
    'web/index.html','web/app.js','web/app.css','web/dna.js','web/dna.css','web/sites.js','web/sites.css'
  ].map(name=>'onboarding/center/'+name)
];

function directory(path){
  let dir=parse(path).root;
  if(windows&&!/^[a-z]:\\$/i.test(dir))throw Error();
  for(const part of path.slice(dir.length).split(sep).filter(Boolean)){
    dir=join(dir,part);
    if(!lstatSync(dir).isDirectory())throw Error();
  }
}

function shopArchive(inputs){
  const prefix='Citadel_Workbench/live/';
  const shop=[...inputs.keys()].filter(k=>k.startsWith(prefix)).sort();
  const names=shop.map(k=>k.slice(prefix.length));
  const sums=shop.map((key,i)=>sha(inputs.get(key))+'  '+names[i]+'\n').join('');
  if(names.length!==9||sha(sums)!==shopPin)throw Error('工作台与安装器版本不同');
  const bytes=isolated(dir=>{
    for(const [i,key] of shop.entries()){
      writeFileSync(join(dir,names[i]),inputs.get(key),{mode:0o644,flag:'wx'});
    }
    const owner=windows?['--uid','0','--gid','0','--uname','root','--gname','root']:
      ['--owner=0','--group=0','--mode=0644'];
    const archive=execFileSync(tar,['-cf','-','--format=ustar',...owner,'--',...names],{
      cwd:dir,windowsHide:true,timeout:15000,maxBuffer:2**20,
      env:windows?{SystemRoot:process.env.SystemRoot}:{PATH:'/usr/bin:/bin'}
    });
    // Windows tar encodes ordinary writable files as 0666 and lacks --mode.
    // Normalize only these nine regular USTAR headers, never arbitrary archives.
    let offset=0;
    for(const [i,key] of shop.entries()){
      const data=inputs.get(key);
      const header=archive.subarray(offset,offset+512);
      const field=(start,end)=>header.toString('ascii',start,end).split('\0')[0].trim();
      if(header.length!==512||field(0,100)!==names[i]||field(345,500)||field(156,157)!=='0'||
         field(257,263)!=='ustar'||field(263,265)!=='00'||Number.parseInt(field(124,136),8)!==data.length||
         !archive.subarray(offset+512,offset+512+data.length).equals(data))throw Error('交接包内容不符合预期');
      header.write('0000644\0'+'0000000\0'+'0000000\0',100,'ascii'); // mode, uid, gid
      header.fill(0,265,329);
      header.write('root',265,'ascii');
      header.write('root',297,'ascii');
      header.fill(0x20,148,156);
      const sum=header.reduce((n,b)=>n+b,0);
      header.write(sum.toString(8).padStart(6,'0')+'\0 ',148,'ascii');
      offset+=512+Math.ceil(data.length/512)*512;
    }
    if(archive.length<offset+1024||archive.subarray(offset).some(b=>b!==0))throw Error('交接包尾部异常');
    return gzipSync(archive);
  });
  return {bytes,sums:Buffer.from(sums)};
}

export function stage(destination){
  if(!isAbsolute(destination)||process.versions.node.split('.')[0]!=='24')throw Error();
  const output=resolve(destination);
  directory(dirname(output));
  if(lstatSync(output,{throwIfNoEntry:false}))throw Error();
  const inputs=verify(root,true);
  const shop=shopArchive(inputs);
  inputs.set('server/shop.tgz',shop.bytes);
  inputs.set('server/SHA256SUMS',shop.sums);
  for(const name of ['Revive.cmd','Connect.cmd','Check.cmd','START.txt',...support.map(k=>'Revive_Defense/'+k)]){
    const path=join(root,name);
    directory(dirname(path));
    const st=lstatSync(path);
    if(!st.isFile()||st.nlink!==1||st.size>2**20)throw Error();
    inputs.set(name,readFileSync(path));
  }
  mkdirSync(output,{mode:0o700});
  for(const [name,bytes] of inputs){
    const path=join(output,name);
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
    if(sha(readFileSync(path))!==sha(bytes))throw Error();
  }
  verify(output,true);
  const sums=[...inputs].map(([name,bytes])=>sha(bytes)+'  '+name+'\n').join('');
  writeFileSync(join(output,'SHA256SUMS'),sums,{flag:'wx',mode:0o600});
  return {files:inputs.size,shopSHA256:sha(shop.bytes),manifestSHA256:sha(sums)};
}

if(import.meta.main){
  try{
    if(process.argv.length!==3)throw Error();
    console.log(JSON.stringify(stage(process.argv[2])));
  }catch{
    console.error('组装失败。请检查版本清单、系统 tar 和空闲空间；指定父目录已存在的全新本机目录绝对路径。勿使用未完成的输出。');
    process.exitCode=1;
  }
}
