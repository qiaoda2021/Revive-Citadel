// Read only the public document. No directory serving or external listener.
import http from 'node:http';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('public/index.html',import.meta.url));
const meta=html.toString().match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
const port=Number(process.env.CITADEL_LOCAL_PORT||0);
if(port!==0&&(!Number.isInteger(port)||port<1024||port>65535))throw Error('Expected non-privileged port');
const server=http.createServer({maxHeaderSize:8192,headersTimeout:10000,requestTimeout:12000},(req,res)=>{
 const valid=req.method==='GET'||req.method==='HEAD',page=['/','/index.html'].includes(req.url.split('?')[0]);
 res.writeHead(!valid?405:page?200:404,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':meta+"; frame-ancestors 'none'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
 res.end(valid&&page&&req.method==='GET'?html:undefined)
});
server.maxConnections=64;
server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
