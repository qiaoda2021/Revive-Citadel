import {randomBytes} from 'node:crypto';
import {Resolver} from 'node:dns/promises';
import {site as sample} from '../stationery.mjs';
import {observe} from './dna/index.mjs';
import {confirmFixture,demoStore} from './demo.mjs';
import {canonical,random,newBinding,readReceipt,approve,managedScope,digest,release,savedReleases} from './proof.mjs';
import {buildKit,guide,supportsGuided} from './kit.mjs';

export class InputError extends Error {}
const requireInput=(ok,reason='当前步骤不支持此操作，请刷新确认进度。')=>{
  if(!ok)throw new InputError(reason);
};
const initial=()=>({step:1,revision:0,mode:'demo',name:'',origin:'',id:'',
  verified:false,active:false,approved:false});
const day=86400000;
function challenge(origin,now){
  return {host:'_revive.'+new URL(origin).hostname,value:'revive-site-verification='+random(),expires:now+day};
}
async function resolveTXT(host){
  // Absolute TXT lookup only, never turn a submitted domain into a URL fetch.
  const resolver=new Resolver({timeout:3000,tries:2});
  return resolver.resolveTxt(host+'.');
}

export function center({lookup=resolveTXT,now=Date.now,storage,build=buildKit,learn=observe}={}){
  const saved=storage?.load();
  let current=saved?.current??initial(), privateData=saved?.privateData??{};
  let lab,busy=false;
  if(saved){
    // A downloaded kit must keep its original binding. Before build there is no
    // issued package, so use the current release on the next successful save.
    if(current.mode!=='server'||!savedReleases.includes(privateData.release)||
       (current.kit?(!privateData.kit||privateData.binding?.release!==privateData.release):
         (privateData.kit||privateData.binding)))throw Error('本机档案版本不匹配。');
    if(!current.kit)privateData={...privateData,release};
  }
  function savedKit(){
    const bytes=Buffer.from(privateData.kit,'base64');
    requireInput(digest(bytes)===current.kit.sha256,'本机安装包校验失败，请保留档案并核对备份。');
    return bytes;
  }
  if(current.kit&&current.kit.guided===undefined)current.kit.guided=supportsGuided(savedKit());
  function read(){
    return structuredClone(current);
  }
  function file(type){
    if(current.mode!=='server'||!current.verified||now()>=current.verifiedUntil)return;
    if(type==='guide')return {name:'revive-'+current.id+'.md',bytes:guide(current,current.kit,current.kit?savedKit():undefined)};
    if(type==='kit'&&current.kit&&privateData.kit){
      return {name:current.kit.file,bytes:savedKit()};
    }
    if(type==='approval'&&privateData.approval&&current.approved&&now()<current.approval.expires)
      return {name:'approval.json',bytes:Buffer.from(JSON.stringify(privateData.approval))};
  }
  async function apply(input){
    requireInput(!busy,'上一步仍在执行，请稍后重试。');
    requireInput(input&&typeof input==='object'&&!Array.isArray(input)&&input.revision===current.revision,
      '接入进度已变化，请核对当前步骤。');
    let {action}=input;
    requireInput(typeof action==='string');
    if(action==='activate'&&current.managed&&typeof input.receipt==='string'){
      try{if(JSON.parse(input.receipt).body.kind==='withdrawn')action='withdrawn'}catch{}
    }
    const server=current.mode==='server';
    const fields=action==='add'?['mode','name','origin']:
      server&&['install','activate','withdrawn'].includes(action)?['receipt']:[];
    requireInput(Object.keys(input).every(k=>['action','revision',...fields].includes(k)));
    busy=true;
    let next=structuredClone(current), secrets={...privateData};
    const {step,id,origin}=current;
    const site={id,origin};
    const proofFresh=()=>requireInput(now()<current.verifiedUntil,'域名验证已超过七天。请重新验证域名，保留当前站点和安装包。');
    const importReceipt=kind=>{
      try{return readReceipt(secrets.binding,input.receipt,kind,secrets.approval,now())}
      catch{throw new InputError('收据不匹配或超过 24 小时，请从对应服务器重新导出本次收据。')}
    };
    try{
      if(action==='reset'){
        next=initial();
        secrets={};
      }else if(step===1&&action==='add'){
        requireInput(['server','demo'].includes(input.mode));
        if(input.mode==='demo'){
          Object.assign(next,{name:'纸鹤文具店',...sample});
        }else{
          requireInput(typeof input.name==='string'&&/^[\p{L}\p{N} _.·&()（）-]{1,48}$/u.test(input.name.trim()),
            '店铺名称请使用 1 至 48 个文字、数字或常用标点。');
          try{next.origin=canonical(input.origin)}
          catch{throw new InputError('请填写你管理的 HTTPS 域名，不要填写 IP、端口、路径或保留域名。')}
          Object.assign(next,{mode:'server',name:input.name.trim(),id:'rv-'+randomBytes(6).toString('hex'),
            challenge:challenge(next.origin,now())});
          secrets={release};
        }
        next.step=2;
      }else if(server&&action==='renew'&&!next.active){
        if(step!==2){
          requireInput(now()>=current.verifiedUntil);
          secrets.resume=step;
          next.step=2;
          next.verified=false;
          delete next.verifiedUntil;
        }
        next.challenge=challenge(origin,now());
      }else if(server&&step===2&&action==='cancelRenew'&&secrets.resume===6&&
               current.managed&&current.approved&&!current.active){
        // A delayed withdrawal is still valid. Never restore a fresh DNS proof.
        next.step=6;
        next.verified=false;
        next.verifiedUntil=0;
        delete next.challenge;
        delete secrets.resume;
      }else if(step===2&&action==='verify'){
        if(server){
          const proof=current.challenge;
          requireInput(now()<proof.expires,'验证记录已过期，请重新生成。');
          let found=false;
          try{
            const records=await lookup(proof.host);
            found=records.some(row=>Array.isArray(row)&&row.join('')===proof.value);
          }catch{}
          requireInput(found&&now()<proof.expires,'还未查到匹配的 TXT 记录。请核对主机名和完整记录值，等待 DNS 生效后重试。');
          next.verifiedUntil=now()+7*day;
          delete next.challenge;
        }else requireInput(confirmFixture(),'演练店铺的身份或接口不匹配。');
        next.verified=true;
        next.step=secrets.resume??3;
        delete secrets.resume;
      }else if(step===3&&action==='build'&&server&&!next.kit){
        proofFresh();
        Object.assign(secrets,newBinding(site,now()));
        const bytes=build(secrets.binding);
        secrets.kit=bytes.toString('base64');
        next.kit={file:'revive-'+id+'.tgz',sha256:digest(bytes),guided:true};
      }else if(step===3&&action==='install'){
        if(server){
          requireInput(next.kit);
          proofFresh();
          let ready=false;
          try{ready=JSON.parse(input.receipt)?.body?.kind==='ready'}catch{}
          requireInput(!ready||next.kit.guided,'旧版安装包请使用手动安装收据 receipt.json。');
          next.checks=importReceipt(ready?'ready':'install');
          next.managed=ready;
        }else{
          lab??=await demoStore();
          next.checks=await lab.check();
        }
        next.step=4;
      }else if(step===4&&action==='check'){
        if(server)proofFresh();
        else next.checks=await lab.check();
        if(next.checks?.length&&next.checks.every(c=>c.passed))next.step=5;
      }else if(step===5&&action==='observe'){
        next.dna=await learn(site);
      }else if((step===5&&action===(current.managed?'approveIngress':'approve'))||
               (step===6&&server&&!current.active&&action===(current.managed?'reapproveIngress':'reapprove'))){
        requireInput(next.dna?.ok===true&&Array.isArray(next.dna.rules)&&next.dna.rules.length>0&&next.dna.rules.every(r=>r.passed===true),
          '请先完成并通过全部隔离验证。');
        if(server){
          proofFresh();
          secrets.approval=approve(secrets.binding,secrets.privateKey,next.dna,now(),
            current.managed?managedScope:undefined,secrets.generation??0);
          delete next.withdrawn;
          delete next.withdrawalChecks;
          next.approval={expires:secrets.approval.body.expires};
        }
        next.approved=true;
        next.step=6;
      }else if(step===6&&next.approved&&action==='activate'&&!next.active){
        if(server){
          proofFresh();
          next.activationChecks=importReceipt('active');
          secrets.activeAt=JSON.parse(input.receipt).body.at;
          next.checkedAt=now();
        }else next.events=await lab.probe();
        next.active=true;
      }else if(step===6&&server&&current.managed&&next.approved&&action==='withdrawn'){
        // A withdrawal can also arrive before the activation receipt or after
        // the approval expired. It must match the exact current generation.
        next.withdrawalChecks=importReceipt('withdrawn');
        const {at,generation}=JSON.parse(input.receipt).body;
        // A replacement issued before this receipt arrived may have a later
        // timestamp, but still belongs to the generation the server closed.
        if(next.active)requireInput(at>secrets.activeAt,'请使用本次启用后生成的撤回收据。');
        secrets.generation=generation+1;
        next.checkedAt=now();
        next.withdrawn=true;
        next.active=false;
        next.approved=false;
        delete next.activationChecks;
        delete next.approval;
        delete secrets.approval;
        delete secrets.activeAt;
      }else if(step===6&&!server&&next.active&&action==='probe'){
        requireInput(next.events.blocked<4,'本轮拦截演示已完成，重新开始可再次体验。');
        next.events=await lab.probe();
      }else if(step===6&&!server&&next.active&&action==='trial'){
        requireInput(!next.trial,'本轮已执行过交易验证，请重新开始演练。');
        // A lost response can follow a committed order. Consume this attempt
        // even on failure so a refresh cannot replay a partially completed sale.
        try{next.trial=await lab.trial()}
        catch{next.trial={ok:false}}
      }else throw new InputError('请按当前接入步骤操作。');
      next.revision=current.revision+1;
      if(server||next.mode==='server'){
        storage?.save(next.mode==='server'?{current:next,privateData:secrets}:null);
      }
      if(action==='reset'&&lab){await lab.close();lab=undefined}
      current=next;
      privateData=secrets;
      return read();
    }finally{busy=false}
  }
  return {read,file,apply,async close(){await lab?.close();storage?.close()}};
}
