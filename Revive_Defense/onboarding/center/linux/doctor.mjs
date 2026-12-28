// Read-only prerequisite checks. Keep tool output and absolute local paths out of reports.
import {spawnSync} from 'node:child_process';
import {lstatSync} from 'node:fs';
import {system} from './system.mjs';

function run(executable,args,pattern){
  const result=spawnSync(executable,args,{cwd:'/',timeout:15000,maxBuffer:65536,encoding:'utf8',
    env:{PATH:'/usr/sbin:/usr/bin',LANG:'C',SYSTEMD_PAGER:'cat'},stdio:['ignore','pipe','pipe']});
  if(result.status!==0||(pattern&&!pattern.test(result.stdout)))throw Error('missing tool');
}
function nodeCheck(){
  for(const file of ['/opt','/opt/revive','/opt/revive/node']){
    const st=lstatSync(file);
    if(st.uid!==0||(st.mode&0o022)||(file.endsWith('/node')?
      !st.isFile()||(st.mode&5)!==5:!st.isDirectory()||!(st.mode&1)))throw Error('node path');
  }
  run('/opt/revive/node',['--version'],/^v24\./);
}
export function dependencies(site,adapter=system,exec=run,node=nodeCheck){
  const tasks=[
    ['Ubuntu 与 systemd','使用 Ubuntu 24.04、systemd 255 或以上版本和管理员终端。',()=>adapter.platform()],
    ['Node 24','请检查 /opt/revive/node 版本、属主和权限。',node],
    ['Nginx','请安装 nginx，并确认配置检查通过。',()=>exec('/usr/sbin/nginx',['-t'])],
    ['Python 与 SQLite','请安装 Python 3 和 SQLite 3.37 或更高版本。',
      ()=>exec('/usr/bin/python3',['-IB','-c','import sqlite3,sys;sys.exit(sqlite3.sqlite_version_info<(3,37))'])],
    ['目录锁','请安装 util-linux，并确认 flock 可用。',()=>exec('/usr/bin/flock',['--version'])],
    ['服务模板检查','请确认 systemd-analyze 可用。',()=>exec('/usr/bin/systemd-analyze',['--version'])],
    ...['www-data',site.id+'-store',site.id+'-agent'].map(name=>[
      '专用账号 '+name,'请检查同名主组、独占成员和禁用登录设置。',()=>adapter.account(name)])
  ];
  return tasks.map(([title,hint,task])=>{
    try{task();return {title,passed:true,detail:'可用。'}}
    catch{return {title,passed:false,detail:hint}}
  });
}
