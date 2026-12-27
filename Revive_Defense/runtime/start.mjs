// Single-site Linux service entry. Only systemd credentials and fixed local
// state directories are accepted. No setup, migration or simulated fault modes.
import {readFileSync,lstatSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {siteProfile} from '../onboarding/profile.mjs';
import {localControl} from '../control.mjs';
import {serveAgent,serveStore} from './pipe.mjs';

process.umask(0o077);
const role=process.argv[2];
const {STATE_DIRECTORY:state,CREDENTIALS_DIRECTORY:credentials,RUNTIME_DIRECTORY:runtime}=process.env;
if(process.platform!=='linux'||process.getuid()===0||process.argv.length!==3||
   !['agent','store'].includes(role)||!credentials?.startsWith('/run/credentials/')||
   !state?.startsWith('/')||state.includes(':'))throw Error('Unexpected service profile');
const read=name=>readFileSync(join(credentials,name),'utf8').trim();
const site=siteProfile(JSON.parse(read('site')));
const entry='/run/revive-'+site.id+'-entry', origin='/run/revive-'+site.id+'-origin';
const folder=lstatSync(join(state,'.')+'/');
if(!folder.isDirectory()||folder.uid!==process.getuid()||(folder.mode&0o777)!==0o700)
  throw Error('Expected private state directory');
const link=read('link');
if(!/^[\w-]{43}$/.test(link))throw Error('Missing shop link');
function database(name){
  const path=join(state,name+'.sqlite'), st=lstatSync(path);
  if(!st.isFile()||st.nlink!==1||st.uid!==process.getuid()||st.size===0||
     (st.mode&0o777)!==0o600)throw Error('Missing or invalid database');
  // Existing files alone are insufficient. Both legacy openers can create
  // tables, and the store can enable first-owner setup on an empty database.
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    db.exec('PRAGMA trusted_schema=OFF');
    const tables=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row=>row.name));
    const required=name==='store'
      ? ['users','sessions','products','orders','favorites','return_checks','ai_settings','inspections','versions','proposals']
      : ['blocks','retention'];
    if(!required.every(key=>tables.has(key))||
       (name==='store'&&(db.prepare("SELECT count(*) AS n FROM users WHERE role='owner'").get().n!==1||
                        !db.prepare('SELECT 1 FROM ai_settings WHERE id=1').get())))
      throw Error('Uninitialized database');
  }finally{db.close()}
  return path;
}
let close;
if(role==='store'){
  if(runtime!==origin||state!==process.env.REVIVE_DATA||process.env.REVIVE_ORIGIN!==site.origin||
     existsSync(join(state,'defense.sqlite'))||existsSync(join(state,'setup.key'))||existsSync(join(credentials,'front'))||
     readFileSync(join(credentials,'revive-ai')).length!==32)throw Error('Invalid store scope');
  const filename=database('store');
  const appFile=name=>pathToFileURL(join(process.cwd(),name+'.mjs'));
  const {workspace}=await import(appFile('server'));
  const {settings}=await import(appFile('settings'));
  const {readModel,storeReview}=await import('./review.mjs');
  const ai={url:process.env.REVIVE_AI_URL,key:process.env.REVIVE_AI_KEY,model:process.env.REVIVE_AI_MODEL};
  const app=workspace({origin:site.origin,filename,ai});
  const review=storeReview(()=>readModel(settings,filename,ai));
  close=await serveStore(app,site,link,review);
}else{
  const [pipe,control,...extra]=(runtime||'').split(':');
  if(pipe!==entry||!(control==='/run/revive-defense-control'||control==='/run/'+site.id+'-control')||extra.length||
     existsSync(join(credentials,'revive-ai'))||existsSync(join(state,'store.sqlite')))throw Error('Invalid agent scope');
  const agent=await serveAgent(site,{historyFile:database('defense'),link,front:read('front'),
    onEvent(event){
      if(!process.stdout.writableNeedDrain)console.log(JSON.stringify({source:'revive-defense',...event}));
    }});
  const local=await localControl(control,agent.policy);
  close=async()=>{
    local.close();
    await agent.close();
  };
}
let stopping=false;
async function stop(){
  if(stopping)return;
  stopping=true;
  try{await close();console.log('Revive drained')}
  catch{console.error('Revive drain failed');process.exitCode=1}
}
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
console.log('Revive '+role+' ready');
