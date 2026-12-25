import {mkdirSync,copyFileSync} from 'node:fs';
for(const part of ['server','.openai'])mkdirSync('dist/'+part,{recursive:true});
copyFileSync('worker/index.js','dist/server/index.js');
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
