const fs=require('fs'),crypto=require('crypto');
const get=f=>fs.readFileSync(f,'utf8').replace(/\r\n?/g,'\n').trim(),write=(n,v)=>fs.writeFileSync(n,v);
const hash=v=>crypto.createHash('sha256').update(v).digest('base64');
const js=['engine','helix','system','lab','main'].map(x=>get(x+'.js')).join('\n');
new Function(js);
const csp="default-src 'none'; script-src 'sha256-"+hash(js)+"'; style-src 'unsafe-inline'; img-src data:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'";
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Citadel — Security that remembers</title><meta name="description" content="Explore SiteDNA, a business-aware security prototype for small websites. Test a store rule and replay a release without signing in."><link rel="icon" href="data:,"><style>${get('site.css')}</style></head><body id="top"><div id="app"></div><noscript>Citadel · Enable JavaScript to try SiteDNA.</noscript><script>${js}</script></body></html>`;
write('public/index.html',html);
const old=get('base.mjs');
let worker=old.replace("home=path==='/'||path==='/index.html'", "intro=path==='/'||path==='/index.html',home=intro||path==='/revive'||path==='/revive/'")
.replace("'Content-Security-Policy':policy,","'Content-Security-Policy':intro?introPolicy:policy,")
.replace("body=role?withRole(page,role):page","body=intro?introPage:role?withRole(page,role):page")
.replace(String.raw`href=\"/\" >防护演示`,String.raw`href=\"/revive\" >防护演示`);
worker=worker.replace("entry(false).replaceAll('%2Fadmin',encodeURIComponent(path))","entry(false).replace('站主登录','用户登录').replaceAll('%2Fadmin',encodeURIComponent(path))");
worker=worker.replace('if(log&&!icon&&!robots)',()=>`if(!intro&&home&&status===200&&!head)body=body.replace('<div id="app">','<div style="background:#071926;color:#b9d7ef;padding:9px 6%;font:14px system-ui;display:flex;justify-content:space-between"><a href="/" style="color:#78f0e0">Citadel</a><a href="/#lab" style="color:white">SiteDNA Lab</a></div><div id="app">');
 if(log&&!icon&&!robots)`);
if(!worker.includes('body=intro?')||!worker.includes('intro=path===')||!worker.includes('intro?introPolicy:'))throw Error('worker base mismatch');
worker+='\n'+'const introPage='+JSON.stringify(html.replace('<body id="top">','<body id="top" data-integrated>'))+';\nconst introPolicy='+JSON.stringify(csp+"; frame-ancestors 'none'")+';\n';
write('integrated.mjs',worker);
console.log('Public bytes',Buffer.byteLength(html),'Server bytes',Buffer.byteLength(worker));

