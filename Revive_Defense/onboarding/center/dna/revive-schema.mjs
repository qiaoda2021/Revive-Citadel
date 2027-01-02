// Offline CLI only. Supply a closed, standalone, trusted local backup, never
// a live database: SQLite's immutable reader does not coordinate with writers.
import {lstatSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,extname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync,constants} from 'node:sqlite';
import {derive} from './blueprint.mjs';

function check(condition){
  if(!condition)throw Error('不支持此备份或输入。');
}

function localFile(input){
  check(input&&!/^[\\/]{2}/.test(input)&&!input.startsWith('file:'));
  const file=resolve(input);
  if(process.platform==='win32'){
    // No UNC, device namespaces, alternate data streams or DOS device names.
    check(/^[A-Za-z]:\\[^:]+$/.test(file));
    for(const part of file.slice(3).split('\\'))
      check(!/[. ]$/.test(part)&&!/^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(part));
  }
  // Inspect ancestors top-down: do not resolve a child through a link first.
  const parents=[];
  for(let dir=dirname(file);dir!==dirname(dir);dir=dirname(dir))parents.push(dir);
  for(const dir of parents.reverse())check(lstatSync(dir).isDirectory());
  return file;
}

function fingerprint(file){
  const info=lstatSync(file,{bigint:true});
  check(info.isFile()&&info.nlink===1n&&info.size>0n);
  for(const suffix of ['-wal','-shm','-journal'])
    check(!lstatSync(file+suffix,{throwIfNoEntry:false}));
  return [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join(':');
}

// Only the current Revive shop contract, including the users.id parent key.
// No row data or column metadata from unrelated tables is requested.
const tables={
  products:['id','name','cents','stock','active','version'],
  orders:['id','product','name','cents','uid','at','status','reason'],
  favorites:['uid','product']
};
const allowed=new Set([...Object.keys(tables),'sqlite_schema','sqlite_stat1','sqlite_stat4',
  'users','sessions','activity','traffic','inspections','return_checks','order_operations','ai_settings','versions','proposals','runs']);

function inspect(file){
  const before=fingerprint(file);
  const path=realpathSync.native(file);
  check(fingerprint(path)===before);
  // A plain readOnly connection can still create -wal and -shm next to a
  // clean WAL-mode backup. Escape the filename before appending fixed flags.
  const db=new DatabaseSync(pathToFileURL(path).href+'?mode=ro&immutable=1',{readOnly:true});
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY');
    db.setAuthorizer((action,name,arg,schema)=>{
      const metadata=(name==='table_list'&&arg===null)||
        (name==='table_xinfo'&&arg==='users')||
        (['table_xinfo','foreign_key_list'].includes(name)&&Object.hasOwn(tables,arg));
      return action===constants.SQLITE_PRAGMA&&schema==='main'&&metadata?
        constants.SQLITE_OK:constants.SQLITE_DENY;
    });
    const all=db.prepare('PRAGMA main.table_list').all();
    check(all.some(row=>row.name==='users')&&all.every(row=>row.type==='table'&&allowed.has(row.name)));
    const keys=db.prepare('PRAGMA main.table_xinfo(users)').all().filter(c=>c.pk>0);
    check(keys.length===1&&keys[0].name==='id'&&keys[0].type==='INTEGER'&&keys[0].hidden===0);
    for(const [table,names] of Object.entries(tables)){
      const info=all.find(row=>row.name===table);
      check(info?.strict===1&&info.wr===0&&info.ncol===names.length);
      const columns=db.prepare('PRAGMA main.table_xinfo('+table+')').all();
      check(columns.length===names.length&&columns.every((c,i)=>{
        const type=['name','status','reason'].includes(c.name)?'TEXT':'INTEGER';
        const pk=table==='favorites'?i+1:Number(c.name==='id');
        return c.name===names[i]&&c.hidden===0&&c.type===type&&c.pk===pk&&
          c.notnull===Number(c.name!=='id');
      }));
      const refs=db.prepare('PRAGMA main.foreign_key_list('+table+')').all();
      if(table==='products')check(!refs.length);
      else check(refs.length===2&&refs.every(r=>r.seq===0&&r.to==='id')&&
        refs.some(r=>r.from==='uid'&&r.table==='users')&&
        refs.some(r=>r.from==='product'&&r.table==='products'));
    }
  }finally{db.close()}
  check(fingerprint(path)===before&&fingerprint(file)===before);
  // Only these logical names leave the adapter. Revive models a return inside
  // orders: orders.id -> returns.order and orders.status -> returns.status.
  return {
    orders:['id','uid','product','cents'],products:['id','cents','stock'],
    favorites:['uid','product'],returns:['order','status']
  };
}

function main(args){
  check(args.length===4||args.length===5);
  const [backup,id,origin,output,limit]=args;
  const target=localFile(output);
  check(extname(target).toLowerCase()==='.json'&&!lstatSync(target,{throwIfNoEntry:false}));
  const settings={};
  if(limit!==undefined){
    check(/^[1-9]\d?$/.test(limit));
    settings.maxPriceDrop=Number(limit);
  }
  const entities=inspect(localFile(backup));
  const {source}=derive({site:{id,origin},entities,settings});
  writeFileSync(target,JSON.stringify(source,null,2)+'\n',{mode:0o600,flag:'wx',flush:true});
}

if(import.meta.main){
  try{
    main(process.argv.slice(2));
    console.log('已生成 SiteDNA 结构清单。仅核对了商城表结构，未读取业务记录或验证线上行为。');
  }catch{
    console.error('导出失败。请核对已关闭的单文件 Revive 备份和全新输出路径。');
    console.error('用法：node revive-schema.mjs <备份路径> <站点编号> <HTTPS 来源> <新文件.json> [降价上限 1–99]');
    process.exitCode=1;
  }
}
