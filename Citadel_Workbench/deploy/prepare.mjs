import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const input=readFileSync(new URL('../releases/f1f7d08f/https.conf',import.meta.url),'utf8');
if(createHash('sha256').update(input).digest('hex')!=='6d6822103f57839ac1ec0592dedca9f5f435ab8a5fa15513c7534c44d73cd37a')throw Error('Static base changed');
const rules=[
 'map "$request_method:$uri" $revive_forbidden {',
 '    default 1;',
 '    ~^(GET|HEAD): 0;',
 '    ~^POST:/api/revive/[a-z-]+$ 0;',
 '}',''].join('\n');
const location=[
 '    location ~ ^/(revive(/|\\.html|/app\\.(js|css))?|api/revive/[a-z-]+)$ {',
 '        if ($host != 39.109.58.35) {return 403;}',
 '        client_max_body_size 100000;',
 '        proxy_pass http://127.0.0.1:4317;',
 '        proxy_set_header Host $host;',
 '        proxy_set_header X-Real-IP $remote_addr;',
 '        proxy_set_header X-Forwarded-Proto $scheme;',
 '        proxy_set_header X-Forwarded-For "";',
 '        proxy_connect_timeout 3s;',
 '        proxy_read_timeout 30s;',
 '        add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;',
 '    }'].join('\n');
const out=rules+input.replace('if ($request_method !~ ^(GET|HEAD)$)','if ($revive_forbidden)')
  .replace(/(    location = \/revive.*\n){3}/,()=>location+'\n');
if(!out.includes('proxy_pass')||!out.includes('if ($revive_forbidden)'))throw Error('Unexpected input');
writeFileSync(new URL('./https.conf',import.meta.url),out);
