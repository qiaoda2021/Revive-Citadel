'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createHash} = require('node:crypto');
const {join} = require('node:path');

const read = file => readFileSync(join(__dirname, file), 'utf8');
const sha = (value, format = 'hex') => createHash('sha256').update(value).digest(format);
const home = read('../Citadel_Deploy_35/bundle/index.html');
const html = read('preview/revive.html');
const conf = read('preview/https.conf');

test('官网和交接版未被替换，预览清单与实际文件一致', () => {
  assert.equal(sha(home), 'a451d7051b8b5f93fe72d568b97e1e150b0c4f1d49a6b020c47ec529ae566d70');
  assert.equal(sha(read('../Citadel_Conrad/public/index.html')), 'e3127be64883b1bf901228113ca2daaa455fddc768ff4e7b697c96478b5f8533');
  assert.equal(sha(read('revive.html')), '1d216c860fc3cbf11ea8e065fa0669e1dda53d393ce10427344f89ead7ca4371');
  assert.equal(sha(read('https.conf')), 'edc6fe25e75659ac9a10908fe4c0a3993199fb815062e498df32e645c2f5bedf');
  assert.equal(read('preview/SHA256SUMS'), sha(html)+'  revive.html\n'+sha(conf)+'  https.conf\n');
});

test('预览 HTML 和配套配置只允许相应脚本，保留官网脚本和全部原路由', () => {
  const hashes = source => Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g),
    ([,body]) => "'sha256-" + sha(body,'base64') + "'");
  const scripts = hashes(html);
  assert.equal(scripts.length, 11);
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const header = conf.match(/add_header Content-Security-Policy "([^"]+)"/)[1];
  for (const [policy, expected] of [[meta, scripts], [header, [...hashes(home), ...scripts]]]) {
    assert.equal(policy.match(/script-src ([^;]+)/)[1], expected.join(' '));
    assert.match(policy, /connect-src 'none'/);
    assert.match(policy, /default-src 'none'/);
  }
  assert.equal(conf, read('https.conf').replace(hashes(read('revive.html')).join(' '), scripts.join(' ')));
});
