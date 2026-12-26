import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {reject} from './auth.mjs';
import {aiReady,deepseekUrl as url,testDeepSeek} from './checks.mjs';

const models=['deepseek-flash','deepseek-v4-pro'];
const aad=({model,enabled,revision})=>Buffer.from(JSON.stringify([url,model,!!enabled,revision]));
const stale=()=>reject(409,'配置已变化，请刷新页面后再试。');

export function settings(db,filename,environment){
  db.exec('CREATE TABLE IF NOT EXISTS ai_settings (id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,model TEXT,enabled INTEGER NOT NULL,secret BLOB); INSERT OR IGNORE INTO ai_settings(id,revision,enabled) VALUES(1,0,0)');
  const get=db.prepare('SELECT revision,model,enabled,secret FROM ai_settings WHERE id=1');
  const update=db.prepare('UPDATE ai_settings SET model=?,enabled=?,secret=?,revision=revision+1 WHERE id=1 AND revision=?');
  const file=filename===':memory:'?null:filename+'.ai-key';
  const temporary=file?null:randomBytes(32);
  const credentials=process.env.CREDENTIALS_DIRECTORY;
  function master(create){
    if(!file)return temporary;
    if(credentials)return readFileSync(join(credentials,'revive-ai'));
    if(create&&!existsSync(file))writeFileSync(file,randomBytes(32),{mode:0o600,flag:'wx',flush:true});
    return readFileSync(file);
  }
  function seal(key,config){
    const iv=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',master(true),iv);
    cipher.setAAD(aad(config));
    return Buffer.concat([iv,cipher.update(key,'utf8'),cipher.final(),cipher.getAuthTag()]);
  }
  function open(row){
    if(!row.secret)reject(400,'请填写 DeepSeek API 密钥。');
    try{
      const b=row.secret;
      const decoder=createDecipheriv('aes-256-gcm',master(false),b.subarray(0,12));
      decoder.setAAD(aad(row));
      decoder.setAuthTag(b.subarray(-16));
      return Buffer.concat([decoder.update(b.subarray(12,-16)),decoder.final()]).toString('utf8');
    }catch{
      reject(409,'已保存的密钥无法读取，请重新填写或删除配置。');
    }
  }
  function summary(){
    const r=get.get();
    return {url,models,model:r.model??models[0],revision:r.revision,configured:!!r.secret,
      enabled:!!r.enabled,environment:aiReady(environment)};
  }
  function enabled(){
    const row=get.get();
    return row.secret?!!row.enabled:aiReady(environment);
  }
  function current(){
    const r=get.get();
    if(!r.secret)return environment;
    if(!r.enabled||!models.includes(r.model))return {};
    return {url,model:r.model,key:open(r)};
  }
  function draft(input){
    const {model,key='',revision}=input;
    const row=get.get();
    if(revision!==row.revision)stale();
    if(!models.includes(model)||'url' in input)reject(400,'请选择支持的 DeepSeek 模型。');
    if(typeof key!=='string'||(key!==''&&!/^sk-[a-zA-Z0-9_-]{12,250}$/.test(key)))
      reject(400,'请填写以 sk- 开头的 DeepSeek API 密钥。');
    return {model,key:key||open(row)};
  }
  async function test(input,beforeRequest){
    const options=draft(input);
    beforeRequest();
    await testDeepSeek(options);
    if(get.get().revision!==input.revision)stale();
    return {message:'连接成功，DeepSeek 已返回有效复核结果。'};
  }
  function change(input){
    const {revision,enabled,action}=input;
    if(action==='remove'){
      if(!update.run(null,0,null,revision).changes)stale();
      return {message:'已删除 DeepSeek 配置。'};
    }
    if(action!=='save'||typeof enabled!=='boolean')reject(400,'请核对配置。');
    const {model,key}=draft(input);
    const secret=seal(key,{model,enabled,revision:revision+1});
    if(!update.run(model,Number(enabled),secret,revision).changes)stale();
    return {message:enabled?'已保存并启用 DeepSeek 复核。':'已保存，DeepSeek 复核已关闭。'};
  }
  return {summary,enabled,current,test,change};
}
