'use strict';
const fs=require('node:fs'),path=require('node:path');
require('./synthetic.cjs');
const get=n=>fs.readFileSync(path.join(__dirname,n),'utf8').replace(/^\uFEFF/,'').trim();
// Bundle the same fixed cases and scoring function as the standalone Node protocol.
// Only the local source is evaluated at build time. No user input is compiled.
const src=get('independent.cjs');
const between=(start,stop)=>{
 const a=src.indexOf(start),b=src.indexOf(stop,a);
 if(a<0||b<a)throw Error('Check independent.cjs markers: '+start);
 return src.slice(a,b);
};
const prepare=between('const cases =','const fixtureSHA256');
const {fixtures,reasons}=new Function('assert',prepare+'\nreturn {fixtures,reasons}')(require('node:assert/strict'));
const score=between('const { evaluate }','const report =');
const suite='globalThis.ReviveEvaluateSuite=()=>{\nconst fixtures='+JSON.stringify(fixtures)+', reasons='+JSON.stringify(reasons)+';\n'+score+'\nreturn runs;\n};\n';
let html=get('app.html');
for(const [tag,name] of [['STYLE','ui.css'],['POLICY','policy.js'],['GATE','gateway.js'],['EVENTS','incidents.js'],['VIEWS','console.js'],['SITE_CSS','console.css'],['LAB_STYLE','lab.css'],['TRAFFIC','traffic.js'],['CONTENT','content.js'],['REPLAY','replay.js'],['LAB','lab.js'],['CX_STYLE','directory.css'],['CX_DATA','directory-data.js'],['CX_UI','directory.js'],['APP','ui.js']]){
 const content=(tag==='APP'?suite:'')+get(name);
 if(!name.endsWith('.css'))new Function(content);
 if(/<\/script/i.test(content))throw Error(name);
 if(!html.includes('/*'+tag+'*/')) throw Error('missing '+tag);
 html=html.replace('/*'+tag+'*/',()=>content);
}
const out=path.join(__dirname,'..','01_Prototype','Revive.html');
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,html);
fs.copyFileSync(path.join(__dirname,'serve.mjs'),path.join(path.dirname(out),'serve.mjs'));
require('./bundle.cjs');
console.log('Revive.html',Buffer.byteLength(html),'bytes; cases:',fixtures.length);
