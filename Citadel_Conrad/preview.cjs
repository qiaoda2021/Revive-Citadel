const http=require('http'),fs=require('fs');
const srv=http.createServer((req,res)=>{
 if(req.url.split('?')[0]!=='/'){res.writeHead(404);return res.end()}
 res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync('public/index.html'))
});
srv.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+srv.address().port+'/'))
