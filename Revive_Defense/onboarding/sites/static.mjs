// Local adapter for a trusted, quiescent release directory. No crawling,
// rendering, imports from that directory, or use of the origin as a target.
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync,writeFileSync} from 'node:fs';
import {basename,dirname,extname,isAbsolute,join,parse,relative,resolve,sep} from 'node:path';
import {siteProfile} from '../profile.mjs';
import {MAX_BYTES,MAX_ROUTES,normalize,SiteError,staticPath} from './contract.mjs';

const maxTotal=32*1024*1024;
const stats={bigint:true};
function check(ok){
  if(!ok)throw new SiteError('请核对静态站发布目录和公开页面清单。');
}

function local(input){
  check(typeof input==='string'&&input.length>0&&!/^[\\/]{2}|^[a-z]+:\/\//i.test(input));
  const path=resolve(input);
  if(process.platform==='win32'){
    // Exclude network/device paths, streams and DOS aliases.
    check(/^[a-z]:\\[^:]+$/i.test(path));
    for(const part of path.slice(3).split('\\'))
      check(!/[. ]$/.test(part)&&!/^(?:aux|prn|con|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
  }
  return path;
}

function directory(path){
  // lstat every ancestor first, including the release root and output parent.
  let dir=parse(path).root;
  for(const part of path.slice(dir.length).split(sep)){
    dir=join(dir,part);
    check(lstatSync(dir).isDirectory());
  }
  const real=realpathSync.native(path);
  check(process.platform==='win32'?real.toLowerCase()===path.toLowerCase():real===path);
  return real;
}

function releaseRoot(input){
  const root=directory(local(input));
  check(root!==dirname(root));
  if(process.platform==='win32'){
    check(!/^[a-z]:\\(?:Windows|System Volume Information|\$Recycle\.Bin)(?:\\|$)/i.test(root));
  }else{
    check(!/^\/(?:dev|proc|sys|etc|run|boot)(?:\/|$)/.test(root));
  }
  return root;
}

function publicPaths(paths){
  check(Array.isArray(paths)&&paths.length>0&&paths.length<=MAX_ROUTES&&
    Reflect.ownKeys(paths).length===paths.length+1);
  const result=[],seen=new Set();
  for(let i=0;i<paths.length;i++){
    const entry=Object.getOwnPropertyDescriptor(paths,i);
    check(entry?.enumerable&&Object.hasOwn(entry,'value')&&staticPath(entry.value));
    const path=entry.value;
    check(!seen.has(path.toLowerCase()));
    seen.add(path.toLowerCase());
    result.push(path);
  }
  check(seen.has('/'));
  return result;
}

function locate(root,path){
  const file=join(root,path==='/'?'index.html':path.slice(1));
  // Only inspect the listed path; no traversal of sibling directories.
  check(directory(dirname(file))===dirname(file));
  const info=lstatSync(file,stats);
  check(info.isFile()&&info.nlink===1n&&info.size<=BigInt(MAX_BYTES)&&
    (path!=='/'||info.size>0n)&&realpathSync.native(file)===file);
  return {file,info};
}

function unchanged(a,b){
  check(b.isFile()&&b.nlink===1n&&a.dev===b.dev&&a.ino===b.ino&&
    a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs);
}

function digest(file,info,buffer){
  const flags=constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0);
  const fd=openSync(file,flags);
  try{
    unchanged(info,fstatSync(fd,stats));
    const hash=createHash('sha256');
    // Bound every read even if a file grows while being inspected.
    let remaining=Number(info.size);
    while(remaining){
      const n=readSync(fd,buffer,0,Math.min(buffer.length,remaining),null);
      check(n>0);
      hash.update(buffer.subarray(0,n));
      remaining-=n;
    }
    unchanged(info,fstatSync(fd,stats));
    return hash.digest('hex');
  }finally{closeSync(fd)}
}

export function buildStatic(root,site,paths){
  try{
    const identity=siteProfile(site);
    check(!Object.hasOwn(identity,'fixedIPv4'));
    const listed=publicPaths(paths);
    const dir=releaseRoot(root);
    const seen=new Set();
    let total=0;
    const files=listed.map(path=>{
      const {file,info}=locate(dir,path);
      const key=info.dev+':'+info.ino;
      total+=Number(info.size);
      check(!seen.has(key)&&total<=maxTotal);
      seen.add(key);
      return {path,file,info};
    });
    const buffer=Buffer.alloc(64*1024);
    const routes=files.map(({file,info,path})=>({
      method:'GET',path,access:'public',bytes:Number(info.size),sha256:digest(file,info,buffer)
    }));
    for(const {info,path} of files)unchanged(info,locate(dir,path).info);
    return normalize({version:1,kind:'static',site:identity,routes});
  }catch{
    // Never pass a filesystem error, a user-provided value or a local path on.
    throw new SiteError('无法生成静态站清单。请核对站点信息、公开路径、文件类型与大小。');
  }
}

function main([root,id,origin,output,...paths]){
  const dir=releaseRoot(root);
  const destination=local(output);
  check(extname(destination).toLowerCase()==='.json');
  const parent=directory(dirname(destination));
  const rel=relative(dir,parent);
  check(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep));
  const file=join(parent,basename(destination));
  check(!lstatSync(file,{throwIfNoEntry:false}));
  const manifest=buildStatic(dir,{id,origin},paths);
  writeFileSync(file,JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600,flush:true});
}

if(import.meta.main){
  try{
    main(process.argv.slice(2));
    console.log('已生成静态站清单，仅记录指定公开文件的路径、大小和摘要，未访问线上站点。');
  }catch{
    console.error('生成失败。请核对静态站、公开文件和发布目录外的全新 JSON 路径。');
    console.error('用法：node static.mjs <发布目录> <站点编号> <HTTPS 来源> <新文件.json> / [其他公开路径…]');
    process.exitCode=1;
  }
}
