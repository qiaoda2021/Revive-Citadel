'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const full=require('../02_Local_Only/synthetic-customers.json').members;
require('./directory-data.js');require('./directory.js');require('./policy.js');
const rows=ReviveDirectory,ord=rows.flatMap(c=>c.orders),claims=ord.filter(x=>x.claim);
test('72 customers, 180 orders and 30 unique return tickets with consistent dates',()=>{
 a.deepEqual([rows.length,ord.length,claims.length],[72,180,30]);
 for(const list of [rows,ord,claims.map(o=>o.claim)])a.equal(new Set(list.map(x=>x.id)).size,list.length);
 for(const c of rows) for(const o of c.orders){
  a.ok(c.joined<o.date&&o.date<='2026-12-18');
  if(o.claim)a.ok(o.date<o.claim.date&&o.claim.date>='2026-12-12'&&o.claim.date<='2026-12-18');
 }
});
test('No full fixture identity fields in the public artifact',()=>{
 a.equal(full.length,72);
 const sources=['Revive.html','worker.mjs'].map(n=>fs.readFileSync(path.join(__dirname,'../01_Prototype',n),'utf8'));
 for(const [i,c] of full.entries()){
  a.equal(c.id,rows[i].id);a.ok(c.email.endsWith('@example.invalid'));a.ok(c.phone.startsWith('000-TEST-'));
  for(const item of [c.name,c.phone,c.address,c.email]) for(const src of sources)a.equal(src.includes(item),false,'Fixture escaped');
 }
});
test('Both language projections: 30 tickets from 24 users; matching requires consent',()=>{
 for(const lang of [0,1]){
  const tickets=ReviveCustomers({t:(...x)=>x[lang]}).tickets();
  const check=consent=>RevivePolicy.evaluate({tickets,entry:true,exit:true,consent,dedupe:true});
  a.equal(check(false).distinct,null);a.equal(check(true).distinct,24);
  a.deepEqual(check(true).delivered,{size:12,damage:6,wrong:6,other:6});
 }
});
