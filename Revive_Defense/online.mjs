import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {statSync} from 'node:fs';
import {once} from 'node:events';
import {protect} from './defend.mjs';
import {localControl} from './control.mjs';

// The existing service owns storage and authentication. Exercise
// exactly the same middleware on an isolated in-memory store before switching.
process.umask(0o077);
const trial=process.argv[2]==='--trial';
const {REVIVE_ORIGIN:origin,REVIVE_DATA:folder,REVIVE_PORT,RUNTIME_DIRECTORY:dir}=process.env;
const port=trial?0:Number(REVIVE_PORT);
if(!trial && (origin!=='https://39.109.58.35'||folder!=='/var/lib/revive'||port!==4317||
  dir!=='/run/revive-defense-control'||process.cwd()!=='/opt/revive/app'))throw Error('Service profile changed');
if(!origin||!dir||!process.getuid())throw Error('Missing service isolation');
if(!trial&&!statSync(join(folder,'store.sqlite')).isFile())throw Error('Existing store required');
const {workspace}=await import(pathToFileURL(join(process.cwd(),'server.mjs')));
const app=workspace(trial?{origin,filename:':memory:',interval:0,ai:{}}:{
  origin,filename:join(folder,'store.sqlite'),setupFile:join(folder,'setup.key'),
  ai:{url:process.env.REVIVE_AI_URL,key:process.env.REVIVE_AI_KEY,model:process.env.REVIVE_AI_MODEL}
});
const policy=protect(app,{origin,historyFile:trial?':memory:':join(folder,'defense.sqlite'),onEvent(event){
  if(!process.stdout.writableNeedDrain)console.log(JSON.stringify({source:'revive-defense',...event}));
}});
const local=await localControl(dir,policy);
const {server}=app;
server.listen(port,'127.0.0.1');
await once(server,'listening');
console.log('Revive defense active '+server.address().port);
function stop(){
  local.close();
  server.close();
  setTimeout(()=>server.closeAllConnections(),28000).unref();
}
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
