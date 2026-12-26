import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n?/g,'\n');
const sha=(data,fmt='hex')=>crypto.createHash('sha256').update(data).digest(fmt);
const path='../Citadel_Deploy_35/simple/';
const src=read(path+'revive.html'),config=read(path+'https.conf');
assert.equal(sha(src),'e89d4440a85d621dc5c411704460a5faac6f509ed6ea83b059c3640a571e0825');
assert.equal(sha(config),'f91078cf4095eacbd14e6ced68bc82434b6c6f34b00ea570135e6568053f7988');
assert.equal(sha(read('../Citadel_Deploy_35/bundle/index.html')),'a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70');
const dna=read('../Citadel_Conrad/engine.js');
assert.equal(sha(fs.readFileSync('../Citadel_Conrad/engine.js')),'80ae4aa9af4128825b53b4252d711b7fd4a9d2cd61b49cdb0fabc33ca8706b2b');
let html=src;
function patch(from,to){
 const i=html.indexOf(from);assert.ok(i>=0&&i===html.lastIndexOf(from),'anchor: '+from.slice(0,76));
 html=html.slice(0,i)+to+html.slice(i+from.length);
}
function block(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert.ok(i>0&&j>i);return html.slice(i,j)}
patch('</head>','<style>'+read('traffic.css')+'\n'+read('desk.css')+'</style></head>');
patch('||new URLSearchParams(location.search).get(\'lang\')===\'en\', tab=8,',"||new URLSearchParams(location.search).get('lang')==='en', tab=10,");
patch(block('function nav(){','function EasyView(){'),[dna,...['model.js','translate.js','traffic.js','samples.js','desk.js'].map(read)].join('\n')+'\n');
patch(' return {page,act,links,file,focus};',' return {page,act,links,file,focus,recent:()=>recents.slice(),description:kind=>headings()[kind]};');
patch('const easy=EasyView();','const easy=EasyView();const wb=Workbench();tab=wb.initial(tab);');
patch("document.title='Revive · '+t('智能网站保安','Site Guard');","document.title='Revive · '+t('安全工作台','Security workspace');");
const legacy=block(" app.innerHTML=nav()+'<main class=\"container\">"," const listEl=document.querySelector('.tickets')");
const content=legacy.slice(legacy.indexOf('nav()+')+6,legacy.indexOf('+easy.links();'));
patch(block(" document.body.classList.toggle('ez-home',tab>=8);"," const listEl=document.querySelector('.tickets')"),
 " document.body.classList.toggle('ez-home',tab===8||tab===9);\n wb.paint(tab<8?"+content+":tab<10?easy.page():null);\n");
patch("if(el.dataset.act.startsWith('ez-'))","if(el.dataset.act.startsWith('wb-')){wb.act(el.dataset.act.slice(3),v,el);return}\n if(el.dataset.act.startsWith('ez-'))");
patch(" if(key==='ez-file')"," if(key.startsWith('wb-')||el.closest('.wb-view'))return;\n if(key==='ez-file')");
patch("tab=to;render();window.scrollTo(0,0);easy.focus()","tab=to;wb.sync();render();window.scrollTo(0,0);easy.focus()");
patch("case 'mode':config.entry=!!(Number(v)&1);config.exit=!!(Number(v)&2);tab=0;render();window.scrollTo(0,0);break;","case 'mode':config.entry=!!(Number(v)&1);config.exit=!!(Number(v)&2);go(0);break;");
patch('检查无需登录。选择身份后，将前往原商城使用 ChatGPT 账号登录。后台仅限指定管理员。','演示不需要登录。选择身份后将前往原商城，管理员账号才能查看商城后台。');
patch('只清空这个列表？刷新网页可重置本页所有演示记录。','只清空检查列表？其他工具的检查分类会在刷新后清除。');
patch('Clear this list only? Reload to reset all demo history.','Clear this list only? Reload to clear check data in the other tools.');
patch('recents=[];recent()','recents=[];render();recent()');
patch("setSample('dual');render();","setSample('dual');render();");
const tags=s=>Array.from(s.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>{new Function(m[1]);return "'sha256-"+sha(m[1],'base64')+"'"});
const before=tags(src),after=tags(html);
assert.equal(after.length,11);assert.deepEqual(before.slice(0,10),after.slice(0,10));
patch(before.join(' '),after.join(' '));
assert.ok(config.includes(before.join(' ')));
assert.ok(!/U1001|REVIVE_OWNER_EMAIL|oai-authenticated-user-email|000-DEMO-/.test(html));
// Keep the transferred HTML, Nginx config and checksums intact.
const out='preview/';
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(out+'revive.html',html);
fs.writeFileSync(out+'https.conf',config.replace(before.join(' '),()=>after.join(' ')));
const manifest=['revive.html','https.conf'].map(x=>sha(fs.readFileSync(out+x))+'  '+x).join('\n')+'\n';
fs.writeFileSync(out+'SHA256SUMS',manifest);
console.log('Citadel_Workbench/preview/');
console.log(manifest);
