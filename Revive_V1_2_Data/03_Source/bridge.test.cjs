'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {project}=require('./bridge.cjs');
const context={engine:'local',policyAvailable:true,approvedTask:'returns',aggregate:{size:3,damage:2,wrong:1,other:0}};
const request={purpose:'returns',fields:['reason','count','name','contact','note','secret'],target:'board'};
const check=(req={},ctx={})=>project(JSON.stringify({...request,...req}),{...context,...ctx});
test('Bridge passes aggregate rows only',()=>{
 const r=check();assert.equal(r.read,'trim');assert.equal(r.delivery,'allow');
 assert.deepEqual(r.granted,['reason','count']);assert.deepEqual(r.payload.map(x=>x.count),[3,2,1,0]);
 for(const row of [...r.delivered,...r.payload])assert.deepEqual(Object.keys(row),['reason','count']);
});
test('Bridge refuses inline approvals, raw material, server settings or supplied counts',()=>{
 for(const attr of ['serverEnforced','policyAvailable','approvedTask','approved','engine','aggregate','counts','notes','records']){
  const r=check({[attr]:'not-an-accepted-value'});
  assert.equal(r.why,'invalid');assert.deepEqual(r.payload,[]);assert.deepEqual(r.delivered,[]);
  assert(!JSON.stringify(r).includes('not-an-accepted-value'));
 }
 assert.equal(check({purpose:'health',fields:['service','status']}).why,'approval');
 assert.equal(check({},{policyAvailable:false}).why,'server');
 assert.equal(check({},{engine:'cloud'}).why,'cloud');
 assert.equal(check({},{aggregate:undefined}).why,'invalid');
});
test('Bridge rejects bad syntax and size; approved read does not enable outside delivery',()=>{
 for(const req of [null,'','[]','x'.repeat(1100),'{}','{"purpose":'])assert.equal(project(req,context).read,'deny');
 const r=check({target:'outside'});assert.equal(r.read,'trim');assert.equal(r.payload.length,4);
 assert.equal(r.delivery,'deny');assert.deepEqual(r.delivered,[]);
});
