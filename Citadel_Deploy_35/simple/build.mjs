import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>readFileSync(p,'utf8').replace(/\r\n?/g,'\n');
const sha=(x,fmt='hex')=>createHash('sha256').update(x).digest(fmt);
const src=read('../bundle/revive.html'), conf=read('../bundle/https.conf');
assert.equal(sha(src),'4dd7ac6460c852af72cdfaf8a9e44c7831a760b45ca435acae6e6b993e604b60');
assert.equal(sha(conf),'5382abcdbab8d0f6dfef699ee6477a154e0e88f53e334ccdeaeb341b51828d74');
assert.equal(sha(read('../bundle/index.html')),'a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70');
let out=src;
function patch(from,to){
 const ix=out.indexOf(from);
 assert.ok(ix>=0&&ix===out.lastIndexOf(from),'anchor mismatch: '+from.slice(0,80));
 out=out.slice(0,ix)+to+out.slice(ix+from.length);
}
function range(a,b){const i=out.indexOf(a),j=out.indexOf(b,i+1);assert.ok(i>0&&j>i);return out.slice(i,j)}
patch(range('<body data-role="guest">','<div id="app">'),'<style>'+read('easy.css')+'</style>\n<body data-role="guest">');
patch('</head>','<link rel="icon" href="data:,">');
patch('</style>\n<body data-role','</style></head>\n<body data-role');
patch('请开启 JavaScript 再使用本地实验台。','请启用 JavaScript 进行本机检查。');
// Share the existing token matcher. Only the preview uses visible labels.
patch('function tokenize(text) {','function tokenize(text, label) {');
patch("tokens.push(map.get(key));\n      return ' ';","tokens.push(map.get(key));\n      return label ? label(map.get(key)) : ' ';");
patch('root.ReviveContent = Object.freeze({inspect});',`function masked(s,label){
    const clean=normalize(s);
    const safe=tokenize(clean,label).redacted;
    const flat=str=>str.replace(/\\s+/g,' ').trim();
    if(flat(s)===clean){
      const kept=tokenize(s,label).redacted;
      if(flat(kept)===safe)return kept;
    }
    return safe;
  }
  root.ReviveContent = Object.freeze({inspect, masked});`);
// Both interfaces log the same limited metadata, never the original text.
const logBlock=range('     const categories=new Set();','     render();toast(t(\'已检查，');
patch(logBlock,'     logInspection(draft,r);\n');
patch(' return {page,act,change,help};',' function logInspection(draft,r){\n'+logBlock+' }\n return {page,act,change,help,logInspection};');
patch("let english=location.hash==='#en', tab=3,","let english=location.hash==='#en'||new URLSearchParams(location.search).get('lang')==='en', tab=8,");
patch(range('function nav(){','function intro(h,p,tools){'),read('easy.js').replace('/*ART*/',()=>JSON.stringify(read('art.svg').trim()))+'\n');
patch('使用 ChatGPT 账号登录。只有指定管理员账号可以进入后台。','检查无需登录。选择身份后，将前往原商城使用 ChatGPT 账号登录。后台仅限指定管理员。');
patch('Sign in with ChatGPT. Admin access requires the designated account.','No login is needed for checks. Continue to the store to sign in with ChatGPT. Admin access is restricted.');
patch(" app.innerHTML=nav()+'<main"," document.body.classList.toggle('ez-home',tab>=8);\n if (tab>=8){app.innerHTML=nav()+easy.page()+easy.links();return}\n app.innerHTML=nav()+'<main");
patch("</footer></main>';","</footer></main>'+easy.links();");
patch(" const v=el.dataset.v;\n if(el.dataset.act.startsWith('cust-')"," const v=el.dataset.v;\n if(el.dataset.act.startsWith('ez-')){easy.act(el.dataset.act.slice(3),v);return}\n if(el.dataset.act.startsWith('cust-')");
patch(" if(key==='cx-filter')"," if(key==='ez-file'){easy.file(el);return}\n if(key.startsWith('ez-'))return;\n if(key==='cx-filter')");
patch("case 'lang':english=!english;if(!custom)tickets=data(preset);render();break;","case 'lang':english=!english;if(!custom)tickets=data(preset);render();document.querySelector('[data-act=lang]')?.focus({preventScroll:true});break;");
patch('tab=to;render();window.scrollTo(0,0)','if(modal.open)modal.close();tab=to;render();window.scrollTo(0,0);easy.focus()');
patch("setSample('dual');render();","const easy=EasyView();\nsetSample('dual');render();");
const scripts=html=>Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>{new Function(m[1]);return "'sha256-"+sha(m[1],'base64')+"'"});
const old=scripts(src), hashes=scripts(out);
assert.equal(hashes.length,11);
assert.ok(conf.includes(old.join(' ')));
patch(old.join(' '),hashes.join(' '));
const https=conf.replace(old.join(' '),()=>hashes.join(' '));
assert.ok(!/U1001|REVIVE_OWNER_EMAIL|oai-authenticated-user-email|000-DEMO-/.test(out));
assert.ok(out.includes("connect-src 'none'"));
writeFileSync('revive.html',out);writeFileSync('https.conf',https);
const files=['revive.html','https.conf'];
if(existsSync('switch.sh'))files.push('switch.sh');
const sums=files.map(x=>sha(readFileSync(x))+'  '+x).join('\n')+'\n';
writeFileSync('SHA256SUMS',sums);console.log(sums);
