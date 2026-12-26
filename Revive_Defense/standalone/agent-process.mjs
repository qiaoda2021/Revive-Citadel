import {once} from 'node:events';
import {startAgent} from './agent.mjs';
import {controls} from '../control.mjs';

// Only the local supervisor has this Node IPC channel. No network control port.
if(!process.send)throw Error('Use the lab supervisor');
const [{pair,options}]=await once(process,'message');
let online=true;
const agent=await startAgent({...pair,available:()=>online},options);
const execute=controls(agent.policy);
process.on('disconnect',()=>agent.close());
process.on('message',({command,id})=>{
  if(command==='offline'){online=false;return}
  try{process.send({id,result:execute(command)})}
  catch{process.send({id,error:true})}
});
if(process.connected)process.send({url:agent.url});
else await agent.close();
