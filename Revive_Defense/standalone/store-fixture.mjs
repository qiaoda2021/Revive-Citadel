// This launcher is only for the in-memory training shop. It adds a private
// loopback boundary without changing any official shop files or browser assets.
import {once} from 'node:events';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {workspace} from '../../Citadel_Workbench/live/server.mjs';

if(!process.send)throw Error('Launch the isolated shop through the lab');
globalThis.fetch=async()=>{throw Error('External models are disabled in this lab')};
const {server,auth}=workspace({filename:':memory:',ai:{},interval:0});
const secret=randomBytes(32).toString('base64url');
const expected=Buffer.from(secret);
const handler=server.listeners('request')[0];
server.off('request',handler);
server.on('request',(req,res)=>{
  const value=Buffer.from(req.headers['x-revive-link']||'');
  if(value.length!==expected.length||!timingSafeEqual(value,expected)){
    res.writeHead(403,{'Cache-Control':'no-store',Connection:'close'}).end();
    return;
  }
  delete req.headers['x-revive-link'];
  handler.call(server,req,res).catch(()=>res.destroy());
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
process.on('disconnect',()=>{
  server.close();
  server.closeAllConnections();
});
process.send({port:server.address().port,secret,setup:auth.setupKey});
