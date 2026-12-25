// Windows-only filesystem simulation with copies; no OS service commands.
const fs=require('node:fs'),a=require('node:assert/strict'),{spawnSync}=require('node:child_process'),os=require('node:os'),path=require('node:path');
a.equal(process.platform,'win32');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rv-check-'));
const source=fs.readFileSync('revive-install.sh','utf8');
const start=source.indexOf('owned(){'),end=source.indexOf('[[ $'+'{1:---check} == --install ]]');
a.ok(start>0&&end>start);
const block=source.slice(start,end).replaceAll('/var/backups/','./backups/');
a.ok(!block.includes('/var/')&&!block.includes('/etc/')&&!block.includes('apt-get'));
const test='set -euo pipefail\nsite=./site\nconf=./active.conf\ntmp=./incoming\nnginx(){ :; }\nsystemctl(){ :; }\nfail(){ echo "$*";exit 1; }\n'+block;
const run=()=>spawnSync('bash',['restore-test.sh','--rollback'],{cwd:tmp,encoding:'utf8'});
for(const name of ['site','incoming','backups'])fs.mkdirSync(path.join(tmp,name));
for(const name of ['site/index.html','incoming/index.html','incoming/revive.conf','active.conf'])fs.copyFileSync(name.endsWith('html')?'index.html':'revive.conf',path.join(tmp,name));
fs.writeFileSync(path.join(tmp,'restore-test.sh'),test);
const conf=path.join(tmp,'active.conf');fs.appendFileSync(conf,'\n# changed');
let r=run();a.equal(r.status,1,r.stderr);a.match(r.stdout,/Nothing removed/);a.ok(fs.existsSync(conf));
fs.copyFileSync('revive.conf',conf);r=run();a.equal(r.status,0,r.stderr);a.ok(!fs.existsSync(conf));
const backup=fs.readdirSync(path.join(tmp,'backups'))[0];
a.deepEqual(fs.readFileSync(path.join(tmp,'backups',backup,'revive.conf')),fs.readFileSync('revive.conf'));
console.log('PASS: rollback branch refused modified files; identical config archived; content preserved. Filesystem simulation only, no service execution.');

