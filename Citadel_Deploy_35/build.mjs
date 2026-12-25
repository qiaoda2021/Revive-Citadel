import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import worker from '../Citadel_Conrad/integrated.mjs';
const host='39.109.58.35',base='https://revive-dualguard-v11.plaidhazel4096.chatgpt.site';
const sha=(x,format='hex')=>crypto.createHash('sha256').update(x).digest(format);
const publicDoc=fs.readFileSync('../Citadel_Conrad/public/index.html','utf8');
assert.equal(sha(publicDoc),'e3127be64883b1bf901228113ca2daaa455fddc768ff4e7b697c96478b5f8533');
assert.equal(sha(fs.readFileSync('../Citadel_Conrad/integrated.mjs')),'54d0d414ac9d915f14043699b65c78763e0684986f9a77a105bb8d7fbb122356');
const res=await worker.fetch(new Request('https://'+host+'/revive'));assert.equal(res.status,200);
const guest=await res.text();assert.ok(guest.includes('data-role="guest"'));
const site=publicDoc.replaceAll('${base}/revive','/revive').replace("location.replace(base+'/revive'","location.replace('/revive'");
const demo=guest.replace("const base=hosted?'':","const base=").replaceAll("'/admin/customers'","'"+base+"/admin/customers'");
const output='bundle';fs.mkdirSync(output,{recursive:true});
const write=(f,x)=>fs.writeFileSync(output+'/'+f,x);
let hashes=[],policy={};
for(const [n,s] of [['index.html',site],['revive.html',demo]]){
 const scripts=[...s.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>"'sha256-"+sha(m[1],'base64')+"'");
 assert.equal(scripts.length,n==='index.html'?1:11);
 const csp="default-src 'none'; script-src "+scripts.join(' ')+"; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; object-src 'none'";
 const bytes=s.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]+">/i,()=>'<meta http-equiv="Content-Security-Policy" content="'+csp+'">');
 assert.ok(bytes.includes(csp));assert.ok(!/U1001|REVIVE_OWNER_EMAIL|oai-authenticated-user-email|000-DEMO-/.test(bytes));write(n,bytes);policy[n]=csp;hashes.push(sha(bytes)+'  '+n);
}
const allScripts=Object.values(policy).flatMap(c=>c.match(/'sha256-[^']+'/g));
const body=[
 '    root /var/www/citadel-35;',
 '    server_tokens off;',
 '    access_log /var/log/nginx/citadel-35-access.log citadel35;',
 '    add_header Content-Security-Policy "default-src \'none\'; script-src '+allScripts.join(' ')+'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'; connect-src \'none\'; object-src \'none\'; frame-ancestors \'none\'" always;',
 '    add_header X-Content-Type-Options nosniff always;',
 '    add_header Referrer-Policy no-referrer always;',
 '    add_header Cache-Control no-cache always;',
 '    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;',
 '    limit_req zone=citadel35req burst=30 nodelay;',
 '    limit_req_status 429;',
 '    if ($request_method !~ ^(GET|HEAD)$) {return 405;}',
 '    location = / {try_files /index.html =404;}',
 '    location = /index.html {try_files /index.html =404;}',
 '    location = /revive {rewrite ^ /revive.html last;}',
 '    location = /revive/ {rewrite ^ /revive.html last;}',
 '    location = /revive.html {try_files /revive.html =404;}',
 '    location = /favicon.ico {return 204;}',
 ...['user','admin','admin/','admin/orders','admin/products','admin/customers'].map(p=>'    location = /'+p+' {return 302 '+base+'/'+p+';}'),
 '    location / {return 404;}','}'].join('\n');
const head="limit_req_zone $binary_remote_addr zone=citadel35req:1m rate=10r/s;\nlog_format citadel35 '$time_iso8601 $request_method $status $body_bytes_sent';\nserver {\n    listen 80;\n    server_name "+host+";\n    location ^~ /.well-known/acme-challenge/ {root /var/www/citadel-acme; try_files $uri =404;}\n";
write('plain.conf',head+body+'\n');
const live='/etc/letsencrypt/live/'+host+'/';
write('https.conf',head+'    location / {return 308 https://'+host+'$request_uri;}\n}\nserver {\n    listen 443 ssl default_server;\n    server_name '+host+';\n    ssl_certificate '+live+'fullchain.pem;\n    ssl_certificate_key '+live+'privkey.pem;\n    ssl_protocols TLSv1.2 TLSv1.3;\n    ssl_session_cache shared:Citadel35TLS:5m;\n'+body+'\n');
console.log(hashes.join('\n'));
