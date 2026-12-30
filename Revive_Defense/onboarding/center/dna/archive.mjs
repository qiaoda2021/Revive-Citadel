import {DatabaseSync} from 'node:sqlite';
import {siteProfile} from '../../profile.mjs';
import {random} from '../proof.mjs';
import {derive,rehearse,samples,priceImpact} from './blueprint.mjs';

export class ArchiveError extends Error {}
const check=(ok,reason='请核对档案请求中的站点、版本和操作。')=>{
  if(!ok)throw new ArchiveError(reason);
};
function identity(input){
  let site;
  try{site=siteProfile(input)}catch{throw new ArchiveError('请核对档案站点编号和 HTTPS 域名。')}
  check(!Object.hasOwn(site,'fixedIPv4'));
  return site;
}
const number=value=>Number.isSafeInteger(value)&&value>0;

// The private vault owns the connection. This append-only table is deliberately
// separate from the single resettable onboarding session and its signing keys.
export function historyStore(db){
  db.exec(`CREATE TABLE IF NOT EXISTS dna_versions(
    id TEXT NOT NULL, origin TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
    at INTEGER NOT NULL, restoredFrom INTEGER, data TEXT NOT NULL,
    PRIMARY KEY(id,version)
  ) STRICT`);
  const list=db.prepare(`SELECT id,origin,version,at FROM dna_versions AS v
    WHERE version=(SELECT max(version) FROM dna_versions WHERE id=v.id)
    ORDER BY at DESC,id`);
  const versions=db.prepare('SELECT version,at,restoredFrom FROM dna_versions WHERE id=? AND origin=? ORDER BY version DESC');
  const latest=db.prepare('SELECT version,origin FROM dna_versions WHERE id=? ORDER BY version DESC LIMIT 1');
  const load=db.prepare('SELECT * FROM dna_versions WHERE id=? AND origin=? AND version=?');
  // Compare-and-append in one statement. Even two open previews of a new site
  // cannot overwrite a confirmed version or rebind its ID to another origin.
  const insert=db.prepare(`INSERT INTO dna_versions(id,origin,version,at,restoredFrom,data)
    SELECT ?,?,?,?,?,? WHERE (SELECT coalesce(max(version),0) FROM dna_versions WHERE id=?)=?
    AND NOT EXISTS (SELECT 1 FROM dna_versions WHERE id=? AND origin<>?)`);
  return {
    list:()=>list.all().map(({id,origin,version,at})=>({site:{id,origin},version,at})),
    history:site=>versions.all(site.id,site.origin).map(row=>({...row})),
    head(site){
      const row=latest.get(site.id);
      check(!row||row.origin===site.origin,'该编号已绑定其他域名。请核对站点，或为新站使用独立编号。');
      return row?.version??0;
    },
    get(site,version){
      check(number(version));
      const row=load.get(site.id,site.origin,version);
      check(row,'找不到这家店铺的指定版本，请刷新后重试。');
      const data=JSON.parse(row.data);
      check(data.source.site.id===site.id&&data.source.site.origin===site.origin,'站点档案不一致。');
      return {...data,version,at:row.at,restoredFrom:row.restoredFrom};
    },
    append({source,rules,report,changes,base,restoredFrom},at){
      const {id,origin}=source.site;
      const data=JSON.stringify({source,rules,report,changes});
      const result=insert.run(id,origin,base+1,at,restoredFrom,data,id,base,id,origin);
      check(result.changes===1,'档案已更新，请重新核对差异。');
    }
  };
}

function compare(previous,{source,rules}){
  const changes=[];
  function add(label,before,after){
    if(before!==after)changes.push({label,before:before??'无',after:after??'无'});
  }
  const names={orders:'订单',products:'商品',favorites:'收藏',returns:'退货'};
  for(const [key,name] of Object.entries(names)){
    add(name+'字段',previous?.source.entities[key]?.join('、'),source.entities[key]?.join('、'));
  }
  const limit=config=>config?.settings.maxPriceDrop===undefined?undefined:config.settings.maxPriceDrop+'%';
  add('单次降价上限',limit(previous?.source),limit(source));
  const old=new Map(previous?.rules.map(rule=>[rule.id,rule]));
  const next=new Map(rules.map(rule=>[rule.id,rule]));
  const active=items=>items.filter(rule=>rule.enabled).length;
  const impact={before:active(previous?.rules??[]),after:active(rules),transitions:[],
    price:priceImpact(previous,{source,rules})};
  const state=rule=>!rule?undefined:rule.required?'必需':rule.enabled?'已开启':'已关闭';
  const note=rule=>rule?.note?'「'+rule.note+'」':undefined;
  for(const id of new Set([...old.keys(),...next.keys()])){
    const a=old.get(id),b=next.get(id);
    const title=(b??a).title;
    if(a?.enabled!==b?.enabled)
      impact.transitions.push({title,before:a?.enabled??null,after:b?.enabled??null});
    add(title,state(a),state(b));
    add(title+' · 备注',note(a),note(b));
  }
  return {changes,impact};
}

const fields={
  list:[], read:['site','version'], retest:['site','version'],
  preview:['base','source','edits'], previewRestore:['base','site','version'],
  confirm:['base','site','ticket']
};

// Previews are kept inside this unlocked process only. The browser can edit
// the declaration, never submit its own report, history entry or approval.
export function archive({storage,now=Date.now}={}){
  const memory=storage?.dna?null:new DatabaseSync(':memory:');
  const store=storage?.dna??historyStore(memory);
  const drafts=new Map();
  function read(site,version){
    const head=store.head(site);
    const record=store.get(site,version===undefined?head:version);
    return {head,record,history:store.history(site)};
  }
  function apply(input){
    check(input&&typeof input==='object'&&!Array.isArray(input));
    const {action,base,version}=input;
    check(typeof action==='string'&&Object.hasOwn(fields,action)&&
      Object.keys(input).every(k=>k==='action'||fields[action].includes(k)));
    if(action==='list')return {sites:store.list(),samples:structuredClone(samples)};
    const site=identity(action==='preview'?input.source?.site:input.site);
    if(action==='read')return read(site,version);
    if(action==='retest'){
      const record=store.get(site,version);
      return {report:rehearse(record.source,record.rules)};
    }
    check(base===store.head(site),'站点版本已变化，请重新读取档案并核对差异。');
    const time=now();
    for(const [key,draft] of drafts)if(time>=draft.expiresAt)drafts.delete(key);
    if(action==='confirm'){
      const draft=drafts.get(input.ticket);
      check(draft&&draft.base===base&&draft.source.site.id===site.id&&draft.source.site.origin===site.origin,
        '本次预览已失效或与站点不符，请重新验证。');
      const report=rehearse(draft.source,draft.rules);
      check(report.ok,'复验未通过，已保留当前版本。');
      store.append({...draft,report},time);
      drafts.delete(input.ticket);
      return read(site);
    }

    const previous=base?store.get(site,base):null;
    const restore=action==='previewRestore';
    const target=restore?store.get(site,version):null;
    let plan;
    if(restore){
      plan={source:target.source,rules:target.rules};
    }else{
      plan=derive(input.source,input.edits);
      // A fresh structure import preserves decisions for surviving rules, but
      // a removed capability must not leave a stale rule in the new profile.
      if(previous){
        for(const rule of plan.rules){
          const old=previous.rules.find(r=>r.id===rule.id);
          if(!old)continue;
          const edit=input.edits?.find(e=>e.id===rule.id);
          if(edit?.note===undefined)rule.note=old.note;
          if(!rule.required&&edit?.enabled===undefined)rule.enabled=old.enabled;
        }
      }
    }
    const report=rehearse(plan.source,plan.rules);
    const {changes,impact}=compare(previous,plan);
    const draft={...plan,report,changes,base,restoredFrom:restore?version:null};
    if(!report.ok||!changes.length)return {...draft,ticket:null,expiresAt:null};
    const ticket=random();
    const expiresAt=time+600000;
    if(drafts.size>=16)drafts.delete(drafts.keys().next().value);
    drafts.set(ticket,structuredClone({...draft,expiresAt}));
    // Illustrative comparisons are transient. Do not persist them in the
    // archive, or accept them alongside the confirmation ticket.
    return {...draft,ticket,expiresAt,impact};
  }
  return {apply,close(){drafts.clear();memory?.close()}};
}
