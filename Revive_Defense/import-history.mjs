// Once, at initial cutover only. Read the old service's journal on stdin.
// Never save raw messages, merge an existing database, or read store.sqlite.
import {openSync,closeSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {createHistory,sanitize} from './history.mjs';

process.umask(0o077);
const file=process.argv[2];
if(!file?.endsWith('/seed.sqlite'))throw Error('A new private seed.sqlite is required');
closeSync(openSync(file,'wx',0o600));
const db=createHistory(file);
const now=Date.now();
let accepted=0;
try{
  for await(const line of createInterface({input:process.stdin})){
    if(line.length>512)continue;
    let data;
    try{data=JSON.parse(line)}catch{continue}
    if(data?.source!=='revive-defense')continue;
    const e=sanitize(data);
    if(!e||e.at>now||e.at<now-86400000)continue;
    if(!db.record(e))throw Error('Cannot record earlier event');
    accepted++;
  }
  const {total,counts,truncated}=db.read(24,now);
  if(total!==Math.min(accepted,50000))throw Error('History count mismatch');
  console.log(JSON.stringify({accepted,total,counts,truncated}));
}finally{db.close()}
