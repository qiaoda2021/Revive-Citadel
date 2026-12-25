'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
const html=read('../01_Prototype/Revive.html');
const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");
if(scripts.length<5)throw Error('Incomplete build');
const csp="default-src 'none'; script-src "+scripts.join(' ')+"; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; object-src 'none'; frame-ancestors 'none'";
const mod=read('traffic.js');
const admin=read('admin.html'),code=admin.match(/<script>([\s\S]+?)<\/script>/)[1];
new Function(code);
const adminPolicy="default-src 'none'; script-src 'sha256-"+createHash('sha256').update(code).digest('base64')+"'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const monitor=read('monitor.mjs').replace("/*ADMIN*/''",()=>JSON.stringify(admin)).replace("/*ADMIN_POLICY*/''",()=>JSON.stringify(adminPolicy));
const src='const engine={};\n'+mod.replace('})(globalThis);','})(engine);')+'\nconst ReviveTraffic=engine.ReviveTraffic;\n'+monitor+'\n'+read('edge.mjs')
.replace("/*HTML*/''",()=>JSON.stringify(html)).replace("/*POLICY*/''",()=>JSON.stringify(csp));
const out=path.join(__dirname,'../01_Prototype/worker.mjs');
fs.writeFileSync(out,src);
console.log('Embedded page bytes:',Buffer.byteLength(html),'scripts',scripts.length);
