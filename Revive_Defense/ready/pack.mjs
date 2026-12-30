// Local release staging. No directory walks, user databases or vaults.
// Keep the server-side delivery distinct from the owner's desktop program.
import {createHash} from 'node:crypto';
import {dirname,isAbsolute,join,parse,resolve,sep} from 'node:path';
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {verify} from '../staging/run.mjs';
import {shopPin} from '../onboarding/center/linux/install.mjs';

const root=resolve(import.meta.dirname,'../..');
const sha=data=>createHash('sha256').update(data).digest('hex');
const windows=process.platform==='win32';
const support=[
  'ready/start.mjs','ready/check.mjs','ready/workspace.mjs','ready/README.md','ready/doctor.mjs','ready/pack.mjs',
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
  // Fixed USTAR records only. With no OS-dependent metadata or timestamps,
  // the doctor can reproduce the *uncompressed* package entirely in memory.
  // Never extract an untrusted archive or interpret member paths.
  const parts=[];
  for(const [i,key] of shop.entries()){
    const data=inputs.get(key);
    if(!/^[a-z]{1,80}\.(css|html|js|mjs)$/.test(names[i]))throw Error();
    const header=Buffer.alloc(512);
    header.write(names[i],0,'ascii');
    header.write('0000644\0'+'0000000\0'+'0000000\0',100,'ascii'); // mode, uid, gid
    header.write(data.length.toString(8).padStart(11,'0')+'\0',124,'ascii');
    header.write('00000000000\0',136,'ascii'); // epoch
    header.fill(0x20,148,156);
    header.write('0',156,'ascii');
    header.write('ustar\0'+'00',257,'ascii');
    header.write('root',265,'ascii');
    header.write('root',297,'ascii');
    header.write('0000000\0'+'0000000\0',329,'ascii');
    const sum=header.reduce((n,b)=>n+b,0);
    header.write(sum.toString(8).padStart(6,'0')+'\0 ',148,'ascii');
    parts.push(header,data,Buffer.alloc((512-data.length%512)%512));
  }
  parts.push(Buffer.alloc(1024));
  return {archive:Buffer.concat(parts),sums:Buffer.from(sums)};
}

const fixed=['Revive.cmd','Connect.cmd','Check.cmd','Doctor.cmd','START.txt',...support.map(k=>'Revive_Defense/'+k)];
const manifest=inputs=>[...inputs].map(([name,bytes])=>sha(bytes)+'  '+name+'\n').join('');
function read(name,limit=2**20){
  const path=join(root,name);
  directory(dirname(path));
  const st=lstatSync(path);
  if(!st.isFile()||st.nlink!==1||!st.size||st.size>limit)throw Error();
  return readFileSync(path);
}

export function verifyDelivery(verified){
  const shop=shopArchive(verified);
  const present=name=>lstatSync(join(root,name),{throwIfNoEntry:false});
  if(!present('SHA256SUMS')&&!present('server')&&!present('runtime')){
    read('Revive_Defense/ready/portable.ps1'); // only in a complete source tree
    for(const name of fixed)read(name);
    return '源码版 · 启动文件齐全，商城与安装器匹配；尚未打包。';
  }
  const inputs=new Map(verified);
  const bytes=read('server/shop.tgz');
  const sums=read('server/SHA256SUMS');
  if(!shop.sums.equals(sums)||!gunzipSync(bytes,{maxOutputLength:shop.archive.length}).equals(shop.archive))throw Error();
  inputs.set('server/shop.tgz',bytes);
  inputs.set('server/SHA256SUMS',sums);
  for(const name of fixed)inputs.set(name,read(name));
  const portable=present('runtime');
  if(portable){
    inputs.set('runtime/node.exe',read('runtime/node.exe',160*2**20));
    inputs.set('runtime/LICENSE',read('runtime/LICENSE'));
  }
  // Rebuild from fixed names only. Never turn a line of SHA256SUMS into a path.
  if(!read('SHA256SUMS').equals(Buffer.from(manifest(inputs))))throw Error();
  return (portable?'Windows 便携包':'交接目录')+' · 清单与九文件商城包一致。';
}

export function stage(destination){
  if(!isAbsolute(destination)||process.versions.node.split('.')[0]!=='24')throw Error();
  const output=resolve(destination);
  directory(dirname(output));
  if(lstatSync(output,{throwIfNoEntry:false}))throw Error();
  const inputs=verify(root,true);
  const shop=shopArchive(inputs);
  const compressed=gzipSync(shop.archive);
  inputs.set('server/shop.tgz',compressed);
  inputs.set('server/SHA256SUMS',shop.sums);
  for(const name of fixed)inputs.set(name,read(name));
  mkdirSync(output,{mode:0o700});
  for(const [name,bytes] of inputs){
    const path=join(output,name);
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
    if(sha(readFileSync(path))!==sha(bytes))throw Error();
  }
  verify(output,true);
  const sums=manifest(inputs);
  writeFileSync(join(output,'SHA256SUMS'),sums,{flag:'wx',mode:0o600});
  return {files:inputs.size,shopSHA256:sha(compressed),manifestSHA256:sha(sums)};
}

if(import.meta.main){
  try{
    if(process.argv.length!==3)throw Error();
    console.log(JSON.stringify(stage(process.argv[2])));
  }catch{
    console.error('组装失败。请检查版本清单和空闲空间；指定父目录已存在的全新本机目录绝对路径。勿使用未完成的输出。');
    process.exitCode=1;
  }
}
