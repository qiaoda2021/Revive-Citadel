// Read-only checks only. Do not import the storefront, open SQLite or run a
// listener. A successful check is not a lock, a backup or proof of origin.
import {execFileSync} from 'node:child_process';
import {accessSync,constants,lstatSync} from 'node:fs';
import {homedir} from 'node:os';
import {isAbsolute,join,parse,resolve,sep} from 'node:path';

const windows=process.platform==='win32';
const powershell=()=>join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
// Even -NoProfile can create AppData/Roaming in an otherwise empty profile.
// These two helpers need no profile. Point only the child's profile at a
// known regular file so Windows cannot create a directory beneath it.
const helperEnv={SystemRoot:process.env.SystemRoot,USERPROFILE:process.execPath};

// Same allowlist and ordinary-file requirements in reserve() and the doctor.
// Existing files only; never enumerate a user's directory or follow a link.
export function privateFiles(dir){
  const present=[];
  for(const file of ['instance.sqlite','store.sqlite','defense.sqlite','store.sqlite.ai-key']){
    for(const suffix of ['','-journal','-wal','-shm']){
      const name=file+suffix;
      const info=lstatSync(join(dir,name),{throwIfNoEntry:false});
      if(!info)continue;
      if(!info.isFile()||info.nlink!==1||
          (!windows&&(info.uid!==process.getuid()||(info.mode&0o077))))throw Error();
      present.push(name);
    }
  }
  return present;
}

function windowsPermissions(dir,files){
  // Unlike privateDir(), this must not create a directory or change any ACL.
  // File names come solely from the fixed list above, not directory contents.
  execFileSync(powershell(),['-NoProfile','-NonInteractive','-Command',[
    "$ErrorActionPreference='Stop'",
    '$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User',
    '$items=@(Get-Item -LiteralPath $env:DEST -Force)',
    'if($env:FILES){foreach($name in $env:FILES.Split(",")){',
    '  $items+=Get-Item -LiteralPath ([IO.Path]::Combine($env:DEST,$name)) -Force',
    '}}',
    'foreach($item in $items){',
    '  if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){exit 1}',
    '  if(!$item.PSIsContainer -and ($item.Attributes -band [IO.FileAttributes]::ReadOnly)){exit 1}',
    '  $acl=$item.GetAccessControl()',
    '  $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])',
    '  $modify=[Security.AccessControl.FileSystemRights]::Modify',
    "  if($rules.Count -ne 1 -or $rules[0].IdentityReference -ne $sid -or $rules[0].AccessControlType -ne 'Allow' -or ($rules[0].FileSystemRights -band $modify) -ne $modify){exit 1}",
    '  if($item.PSIsContainer -and (!$acl.AreAccessRulesProtected -or $rules[0].InheritanceFlags -ne 3)){exit 1}',
    '}'
  ].join('\n')],{env:{...helperEnv,DEST:dir,FILES:files.join(',')},
    windowsHide:true,timeout:15000,stdio:'ignore'});
}

export function inspectStorage(userHome){
  const raw=windows?userHome.replaceAll('/','\\'):userHome;
  // Validate before resolve() can hide a parent traversal or expand a relative
  // path. Ordinary trailing separators are harmless, as in reserve().
  if(!isAbsolute(raw)||raw.split(sep).includes('..')||
     (windows?!/^[a-z]:\\/i.test(raw):raw.startsWith('//')))throw Error();
  const home=resolve(raw);
  let parent=parse(home).root;
  if(windows){
    // A drive letter alone does not exclude a mapped share. Check the drive
    // type before inspecting any directory or file on it.
    execFileSync(powershell(),['-NoProfile','-NonInteractive','-Command',
      '$ErrorActionPreference="Stop"; if([IO.DriveInfo]::new($env:DRIVE).DriveType -notin "Fixed","Removable"){exit 1}'],
      {env:{...helperEnv,DRIVE:parent},windowsHide:true,timeout:15000,stdio:'ignore'});
  }
  for(const part of home.slice(parent.length).split(sep).filter(Boolean)){
    parent=join(parent,part);
    if(!lstatSync(parent).isDirectory())throw Error();
  }
  const dir=join(home,'.revive-ready');
  const info=lstatSync(dir,{throwIfNoEntry:false});
  if(!info){
    accessSync(home,constants.W_OK|constants.X_OK);
    return {dir,exists:false};
  }
  if(!info.isDirectory()||(!windows&&(info.uid!==process.getuid()||(info.mode&0o777)!==0o700)))throw Error();
  const files=privateFiles(dir);
  if(windows)windowsPermissions(dir,files);
  else for(const file of files)accessSync(join(dir,file),constants.R_OK|constants.W_OK);
  return {dir,exists:true};
}

export async function doctor(){
  console.log('Revive · 本机只读体检');
  let failed=false;
  async function step(title,hint,run){
    try{
      const detail=await run();
      console.log('  ✓ '+title+' · '+detail);
    }catch{
      failed=true;
      console.log('  ✗ '+title+' · '+hint);
    }
  }
  await step('运行环境','请使用 Node.js 24（含 SQLite），Windows 需要系统 PowerShell；Linux 请用普通账号。',()=>{
    if(!process.version.startsWith('v24.')||!process.getBuiltinModule('node:sqlite')?.DatabaseSync)throw Error();
    if(windows)accessSync(powershell(),constants.X_OK);
    else if(process.platform!=='linux'||!process.getuid()||process.getuid()!==process.geteuid())throw Error();
    return 'Node.js '+process.version+' / '+process.platform+' / '+process.arch+' / SQLite';
  });
  let inputs;
  await step('版本清单','请重新取得同一版本的完整程序，勿混用旧文件。',async()=>{
    const {verify}=await import('../staging/run.mjs');
    inputs=verify(resolve(import.meta.dirname,'../..'),true);
    return inputs.size+' 个文件与候选版本匹配。';
  });
  if(inputs){
    await step('发布文件','请从可信来源重新完整解压到新目录，检查运行时、清单和商城交接包。',async()=>{
      const {verifyDelivery}=await import('./pack.mjs');
      return verifyDelivery(inputs);
    });
  }else console.log('  — 发布文件 · 先修复版本清单，再重新体检。');
  await step('数据目录','请使用自己的本机账号，核对私有目录权限、链接和关键文件；勿删除数据库。',()=>{
    if(process.env.CREDENTIALS_DIRECTORY)throw Error();
    return inspectStorage(homedir()).exists?'目录及已有关键文件的类型与权限检查通过。':'首次使用，尚未创建数据目录。';
  });
  console.log(failed?'体检未通过。请按上方提示处理后重试。':'只读体检通过。可继续隔离自检（check）或启动工作台。');
  return !failed;
}
