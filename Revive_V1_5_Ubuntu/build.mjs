import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import worker from '../Revive_V1_5/01_Prototype/worker.mjs';
const cloud='https://revive-dualguard-v11.plaidhazel4096.chatgpt.site';
const hash=(data,fmt='hex')=>createHash('sha256').update(data).digest(fmt);
const res=await worker.fetch(new Request('http://39.109.58.67/'));
assert.equal(res.status,200);
const prev=await res.text();
assert.ok(prev.includes('const base=hosted?'));
const html=prev.replace("const base=hosted?'':","const base=").replaceAll("'/admin/customers'","'"+cloud+"/admin/customers'").replace("connect-src 'self'","connect-src 'none'")
 .replace("使用 ChatGPT 账号登录。只有指定管理员账号可以进入后台。","将前往 Revive 原站，通过 ChatGPT 验证身份。请勿在 IP 页面输入密码。")
 .replace('Sign in with ChatGPT. Admin access requires the designated account.','Continue to the original HTTPS site to sign in with ChatGPT.');
assert.ok(html.includes('<body data-role="guest">'));
assert.ok(!/U1001|000-DEMO-|shop\.[0-9a-f]{8}@example\.invalid|REVIVE_OWNER_EMAIL|oai-authenticated-user-email/.test(html));
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>"'sha256-"+hash(m[1],'base64')+"'");
assert.equal(scripts.length,11);
const csp="default-src 'none'; script-src "+scripts.join(' ')+"; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; object-src 'none'; frame-ancestors 'none'";
const conf=readFileSync('nginx.template','utf8').replaceAll('\r','').replaceAll('@@CLOUD@@',cloud).replace('@@POLICY@@',csp);
const template=readFileSync('install.template','utf8').replaceAll('\r','');
const script=template.replace('@@CONFIG@@',()=>conf).replaceAll('@@SHA@@',hash(html)).replace('@@BODY@@',()=>gzipSync(Buffer.from(html)).toString('base64').match(/.{1,76}/g).join('\n'));
writeFileSync('index.html',html);writeFileSync('revive.conf',conf);writeFileSync('revive-install.sh',script);
console.log({originalGuest:hash(prev),ubuntu:hash(html),installer:hash(script),scripts:scripts.length});

