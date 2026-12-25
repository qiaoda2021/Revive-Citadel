import {createServer} from 'node:http';
import {serve} from './worker.mjs';
const host='127.0.0.1';
const port=Number(process.env.REVIVE_PORT||8787);
const app=createServer({maxHeaderSize:8192,requestTimeout:12000,headersTimeout:8000},async(req,res)=>{
 try{
  if(req.headers.host!==host+':'+app.address().port||!req.url.startsWith('/')||req.url.startsWith('//')){
    res.writeHead(400);res.end();return;
  }
  const reply=serve({url:'http://'+host+req.url,method:req.method},req.socket.remoteAddress);
  res.writeHead(reply.status,Object.fromEntries(reply.headers));
  res.end(Buffer.from(await reply.arrayBuffer()));
 }catch{res.writeHead(400);res.end()}
});
app.maxConnections=64;
app.on('error',e=>{console.error('Cannot start:',e.code);process.exitCode=1});
app.listen(port,host,()=>console.log('Revive 1.2 http://'+host+':'+app.address().port+'  | Ctrl+C to stop'));
