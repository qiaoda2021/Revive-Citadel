'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const vm = require('node:vm');

// Use the same script order as the offline HTML. No DOM, network or Node APIs in the model.
const source = ['../Citadel_Conrad/engine.js','model.js']
  .map(file => readFileSync(resolve(__dirname,file),'utf8')).join('\n');
const {Desk,DNA} = vm.runInNewContext(source+'\n;({Desk,DNA})');
const get = (app,id) => app.state.items.find(x => x.id === id);
const clone = value => JSON.parse(JSON.stringify(value));
function run(app,...commands) {
  for (const cmd of commands) {
    const len = app.state.history.length;
    assert.equal(app.act(...cmd),true,JSON.stringify(cmd));
    assert.equal(app.state.history.length,len+1);
    assert.equal(app.state.history[0].seq,len+1);
    assert.equal(app.state.history[0].action,cmd[0]);
  }
}
function reject(app,...commands) {
  const state = app.state, saved = app.save();
  for (const cmd of commands) {
    assert.equal(app.act(...cmd),false,JSON.stringify(cmd));
    assert.equal(app.state,state);
    assert.deepEqual(app.save(),saved);
  }
}

test('初始站点：五种状态、两条已发布规则和可导出审计', () => {
  const {items,memory,history} = Desk.create().state;
  assert.deepEqual(Array.from(items,x => x.status),['ready','open','fixed','accepted','dismissed']);
  assert.equal(items[0].title,'顾客可能看到别人的订单');
  assert.equal(items[0].risk,'R3');
  assert.equal(items[0].evidence.length,2);
  assert.equal(items[0].version,2);
  assert.deepEqual(Array.from(items[0].checks,x => x.ok),[true,true,true]);
  assert.deepEqual(Array.from(memory,x => x.id+x.version).sort(),['order1','saved1']);
  assert.equal(history.length,12);
  assert.ok(history.every((x,i) => x.seq === history.length-i && x.label && x.detail));
  assert.equal(clone(history)[0].status,'ready');
});

test('三种场景、九个策略的断言与 SiteDNA 一致，错误策略不能发布', () => {
  for (const [i,spec] of DNA.spec.entries()) {
    const id = spec.id, choices = Desk.policies(id);
    assert.equal(choices[0].id,spec.good);
    assert.deepEqual(choices.map(x => x.id).sort(),DNA.rules[i].slice().sort());
    for (const policy of DNA.rules[i]) {
      const app = Desk.create();
      if (id === 'order') run(app,['approve',id,'fault']);
      if (id === 'saved') run(app,['undo',id]);
      const {memory} = app.state, live = get(app,id).live;
      run(app,['repair',id,policy]);
      const item = get(app,id), ref = DNA.run(i,policy,item.version);
      assert.deepEqual(item.cases,ref.cases);
      assert.equal(item.checks.length,3);
      assert.equal(item.checks.every(x => x.ok),ref.ok);
      assert.equal(item.status,ref.ok?'ready':'failed');
      assert.equal(item.live,live);
      assert.equal(app.state.memory,memory);
      if (!ref.ok) {
        reject(app,['approve',id],['approve',id,'fault'],['undo',id],['retest',id]);
        run(app,['repair',id]);
        assert.equal(get(app,id).policy,spec.good);
        assert.equal(get(app,id).status,'ready');
        assert.equal(app.state.memory,memory);
      }
    }
  }
});

test('业务损坏与问题未修复是不同的失败；重新验证通过仍需批准', () => {
  const app = Desk.create();
  run(app,['repair','price','frozen']);
  assert.deepEqual(Array.from(get(app,'price').checks,x => x.ok),[true,false,true]);
  run(app,['repair','price','reprice']);
  assert.deepEqual(Array.from(get(app,'price').checks,x => x.ok),[true,true,false]);
  run(app,['repair','price']);
  assert.equal(get(app,'price').live,null);
  reject(app,['repair','price'],['accept','price'],['dismiss','price'],['approve','price','unexpected']);
  run(app,['approve','price','healthy']);
  assert.equal(get(app,'price').live,'snapshot');
  assert.equal(app.state.memory.length,3);
  reject(app,['approve','price'],['repair','price']);
});

test('发布异常自动恢复；撤回仅移除本次规则，不影响先前版本或其他问题', () => {
  const app = Desk.create(), original = app.state.memory;
  run(app,['approve','order','fault']);
  assert.equal(get(app,'order').status,'rollback');
  assert.equal(app.state.memory,original);
  assert.match(app.state.history[0].label,/自动回滚/);
  reject(app,['approve','order'],['retest','order']);
  run(app,['repair','order'],['approve','order','healthy'],['retest','order']);
  const pending = get(app,'order');
  assert.equal(pending.version,3);
  assert.equal(pending.policy,app.state.memory[0].policy);
  assert.equal(pending.status,'ready');
  assert.deepEqual(pending.cases,DNA.run(0,'owner',3).cases);
  const prev = app.state.memory;
  run(app,['approve','order','fault']);
  assert.equal(app.state.memory,prev);
  run(app,['repair','order'],['approve','order'],['undo','order']);
  assert.deepEqual(app.state.memory,prev);
  assert.equal(get(app,'order').live,'owner');
  run(app,['undo','saved']);
  assert.equal(get(app,'saved').live,null);
  reject(app,['undo','saved']);
});

test('人工复核允许重新打开，但无模型的场景不能伪造通过或发布', () => {
  const app = Desk.create(), original = app.state.memory;
  for (const id of ['notice','preview']) {
    run(app,['reopen',id]);
    reject(app,['repair',id],['retest',id],['approve',id],['reopen',id]);
    run(app,['dismiss',id],['reopen',id],['accept',id]);
  }
  run(app,['repair','price','reprice'],['accept','price'],['reopen','price']);
  assert.deepEqual(get(app,'price'),get(Desk.create(),'price'));
  assert.equal(app.state.memory,original);
});

test('巡检仅复跑各场景最后一次发布的版本，不计算待批或历史版本', () => {
  const app = Desk.create();
  run(app,['approve','order'],['retest','order'],['undo','saved'],['repair','price']);
  const {items,memory} = app.state;
  run(app,['patrol','site']);
  const event = app.state.history[0];
  assert.equal(event.id,'site');
  assert.equal(event.status,'checked');
  assert.match(event.detail,/3\/3/);
  assert.equal(app.state.items,items);
  assert.equal(app.state.memory,memory);
  reject(app,['patrol','order'],['patrol','site','extra']);
});

test('错误输入、跨场景策略和原型属性不会改变状态', () => {
  const app = Desk.create();
  reject(app,['approve','price'],['retest','price'],['repair','price','owner'],
    ['repair','price',null],['repair','price',['snapshot']],['repair','price','__proto__'],
    ['repair','__proto__'],['toString','price'],['approve','order',{}],['accept','price','extra']);
  assert.equal(Desk.policies('__proto__').length,0);
  assert.throws(() => { app.state.items[1].status = 'fixed'; },TypeError);
  assert.throws(() => { app.state.items[0].cases[0] = false; },TypeError);
  const options = Desk.policies('price');
  options[0].label = 'changed';
  assert.notEqual(Desk.policies('price')[0].label,'changed');
});

test('本地恢复只回放合法操作；损坏日志整体作废，重置不影响其他实例', () => {
  const app = Desk.create();
  run(app,['repair','price','reprice'],['repair','price'],['approve','price','healthy'],
    ['retest','price'],['approve','price','fault'],['patrol','site']);
  const saved = clone(app.save());
  const recovered = Desk.create({...saved,items:[{title:'<external>'}]});
  assert.deepEqual(recovered.state,app.state);
  saved.actions[0][1] = 'notice';
  assert.notDeepEqual(clone(app.save()),saved);
  const initial = Desk.create().state;
  for (const bad of [null,saved,{v:2,actions:[['approve','order']]},
    {v:1,actions:[['approve','order'],['repair','price','<external>']]},
    {v:1,actions:[['approve','order'],['approve','order']]},
    {v:1,actions:[['patrol','site'],{}]},{v:1,actions:Array(2049).fill(['patrol','site'])}]) {
    assert.equal(Desk.create(bad).state,initial);
  }
  app.reset();
  assert.equal(app.state,initial);
  assert.equal(app.save().actions.length,0);
  assert.notEqual(recovered.state,initial);
});

test('到达可恢复上限时拒绝再写，刷新仍能恢复全部操作，重置后可继续', () => {
  const app = Desk.create({v:1,actions:Array(Desk.limit - 1).fill(['patrol','site'])});
  assert.equal(app.full,false);
  run(app,['approve','order','healthy']);
  assert.equal(app.full,true);
  reject(app,['undo','order'],['patrol','site']);
  const restored = Desk.create(app.save());
  assert.deepEqual(restored.state,app.state);
  assert.equal(restored.full,true);
  restored.reset();
  assert.equal(restored.full,false);
  run(restored,['patrol','site']);
});

test('无法恢复的旧记录不能被后续操作覆盖，明确重置才解锁', () => {
  for (const saved of [false, {v:2,actions:[]}, {v:1,actions:[['patrol','site'],['unknown','order']]},
      {v:1,actions:Array(Desk.limit+1).fill(['patrol','site'])}]) {
    const app = Desk.create(saved);
    assert.equal(app.invalid,true);
    reject(app,['patrol','site']);
    app.reset();
    assert.equal(app.invalid,false);
    run(app,['approve','order','healthy']);
  }
});
