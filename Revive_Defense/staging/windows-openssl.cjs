'use strict';
// Local TLS fixtures only. Never leave executable lookup to the working directory.
const {statSync}=require('node:fs');
const {join,resolve}=require('node:path');

module.exports=function windowsOpenSSL(){
  const absolute=path=>/^[a-z]:[\\/]/i.test(path);
  const file=path=>statSync(path,{throwIfNoEntry:false})?.isFile();
  const explicit=process.env.REVIVE_OPENSSL;
  if(explicit){
    if(absolute(explicit)&&/\.exe$/i.test(explicit)&&file(explicit))return explicit;
    throw Error('REVIVE_OPENSSL 必须指向已安装的 OpenSSL 可执行文件的绝对路径。');
  }
  const git='C:/Program Files/Git/usr/bin/openssl.exe';
  if(file(git))return git;
  const cwd=process.cwd().toLowerCase();
  for(const entry of (process.env.PATH||'').split(';')){
    const dir=entry.trim().replace(/^"(.*)"$/,'$1');
    if(!absolute(dir)||resolve(dir).toLowerCase()===cwd)continue;
    const exe=join(dir,'openssl.exe');
    if(file(exe))return exe;
  }
  throw Error('找不到 OpenSSL。请设置 REVIVE_OPENSSL 为 openssl.exe 的绝对路径。');
};
