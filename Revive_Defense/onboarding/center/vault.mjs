import {DatabaseSync} from 'node:sqlite';
import {homedir} from 'node:os';
import {lstatSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {historyStore} from './dna/archive.mjs';

export function privateDir(dir){
  if(process.platform==='win32'){
    // DACL must be owner-only from the first write, including journal files.
    const system=process.env.SystemRoot;
    execFileSync(join(system,'System32/WindowsPowerShell/v1.0/powershell.exe'),[
      '-NoProfile','-NonInteractive','-Command',[
        "$ErrorActionPreference='Stop'",
        '$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User',
        'if(-not [IO.Directory]::Exists($env:DEST)){',
        '$acl=[Security.AccessControl.DirectorySecurity]::new()',
        '$acl.SetAccessRuleProtection($true,$false)',
        "$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))",
        '$null=[IO.Directory]::CreateDirectory($env:DEST,$acl)',
        '}',
        '$dir=Get-Item -LiteralPath $env:DEST -Force',
        'if($dir.Attributes -band [IO.FileAttributes]::ReparsePoint){exit 1}',
        '$acl=$dir.GetAccessControl()',
        '$rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])',
        "if(!$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference -ne $sid -or $rules[0].AccessControlType -ne 'Allow' -or $rules[0].InheritanceFlags -ne 3){exit 1}"
      ].join('\n')
    ],{windowsHide:true,timeout:15000,env:{SystemRoot:system,DEST:dir},stdio:'pipe'});
  }else{
    if(process.platform!=='linux'||process.getuid()===0)throw Error('Ordinary user required');
    if(!lstatSync(dir,{throwIfNoEntry:false}))mkdirSync(dir,{mode:0o700});
  }
  const st=lstatSync(dir);
  if(!st.isDirectory()||(process.platform!=='win32'&&(st.uid!==process.getuid()||(st.mode&0o777)!==0o700)))
    throw Error('Private directory required');
}

export function openVault(home=homedir()){
  const dir=join(home,'.revive-onboarding');
  privateDir(dir);
  const file=join(dir,'center.sqlite');
  for(const suffix of ['','-journal','-shm','-wal']){
    const st=lstatSync(file+suffix,{throwIfNoEntry:false});
    if(st&&(!st.isFile()||st.nlink!==1||(process.platform!=='win32'&&(st.uid!==process.getuid()||(st.mode&0o077)))))
      throw Error('Unexpected state file');
  }
  const previous=process.umask(0o077);
  let db;
  try{db=new DatabaseSync(file)}finally{process.umask(previous)}
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA locking_mode=EXCLUSIVE; PRAGMA secure_delete=ON;'+
      'BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS progress(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL) STRICT; COMMIT');
    return {
      dna:historyStore(db),
      load(){
        const data=db.prepare('SELECT data FROM progress WHERE id=1').get()?.data;
        return data?JSON.parse(data):null;
      },
      save(value){
        if(!value)db.exec('DELETE FROM progress');
        else db.prepare('INSERT OR REPLACE INTO progress VALUES(1,?)').run(JSON.stringify(value));
      },
      close(){db.close()}
    };
  }catch(error){db.close();throw error}
}
