// Local, fictional Revive shop. DNA comes from the bundled SiteDNA engine.
const Desk = (() => {
  'use strict';
  const templates = [
    {
      id:'order', code:'ORD-01', index:0, risk:'R3', area:'订单详情',
      title:'顾客可能看到别人的订单',
      summary:'顾客查看订单时，商城没有核对订单是否属于当前账号。',
      impact:'其他顾客可能看到订单中的商品和金额。',
      evidence:['模拟顾客甲能正常查看自己的订单 R102。','切换为模拟顾客乙后，仍能看到甲的订单 R102。'],
      before:'只要订单存在，就显示详情。',
      caseLabels:['甲能查看自己的订单','乙不能查看甲的订单','乙能查看自己的订单']
    },
    {
      id:'price', code:'PRC-02', index:1, risk:'R2', area:'商品调价',
      title:'商品调价可能改变历史订单金额',
      summary:'历史订单显示的是最新标价，而不是下单时的成交金额。',
      impact:'顾客看到的历史金额可能与实际付款不符。',
      evidence:['模拟订单成交金额为 329 元。','商品涨价到 379 元后，历史订单也显示 379 元。'],
      before:'新订单和历史订单都使用最新标价。',
      caseLabels:['新订单使用最新标价','涨价不影响历史金额','降价不影响历史金额']
    },
    {
      id:'saved', code:'FAV-03', index:2, risk:'R2', area:'我的收藏',
      title:'不同顾客的收藏可能混在一起',
      summary:'收藏列表没有按顾客账号分开显示。',
      impact:'顾客可能看到他人的收藏，自己的选择也更难找到。',
      evidence:['模拟顾客甲收藏了帐篷，乙收藏了营灯。','乙打开收藏列表时，帐篷和营灯同时出现。'],
      before:'所有顾客共用一份收藏列表。',
      caseLabels:['甲能找到自己的帐篷','乙看不到甲的帐篷','乙能找到自己的营灯']
    },
    {
      id:'notice', code:'NTC-04', index:null, risk:'R1', area:'订单提醒',
      title:'订单提醒中会显示商品名称',
      summary:'顾客开启通知预览后，提醒中会出现商品名称。',
      impact:'如果顾客与他人共用设备，购买内容可能被看到。',
      evidence:['模拟提醒中包含商品名，不含地址和电话。','顾客可在通知设置中关闭内容预览。'],
      before:'开启预览时，提醒会显示商品名称。',
      after:'由店主决定是否保留商品名称。', caseLabels:[]
    },
    {
      id:'preview', code:'PRE-05', index:null, risk:'R1', area:'商品预览',
      title:'未上架的商品可能提前展示',
      summary:'店员预览页面显示了尚未上架的商品。',
      impact:'如果顾客也能看到，可能提前获知新品信息。',
      evidence:['预览使用的是模拟店员账号。','切换到模拟顾客账号后，商品未出现在列表中。'],
      before:'商品预览仅对店员开放。',
      after:'由店主复核预览账号，无需自动改动。', caseLabels:[]
    }
  ];

  const options = {
    order:[
      ['owner','只看自己的订单','只向订单所属的顾客显示详情。'],
      ['closed','关闭订单详情','所有顾客都不能查看订单，包括自己的订单。'],
      ['shared','共用订单列表','所有顾客都能查看同一批订单。']
    ],
    price:[
      ['snapshot','保留下单时的金额','历史订单保留成交金额，新订单使用最新标价。'],
      ['reprice','统一使用最新标价','新订单和历史订单都随商品调价更新。'],
      ['frozen','冻结所有价格','新订单和历史订单都保留原价。']
    ],
    saved:[
      ['scope','按账号分开收藏','每位顾客只能看到自己收藏的商品。'],
      ['global','合并收藏','把所有顾客的收藏放在同一份列表里。'],
      ['none','隐藏所有收藏','所有顾客都看不到收藏，包括自己的收藏。']
    ]
  };
  function policies(id) {
    if (typeof id !== 'string' || !Object.hasOwn(options,id)) return [];
    return options[id].map(([id,label,detail]) => ({id,label,detail}));
  }

  // Freeze completed snapshots. Older history and memory rows are shared, not rewritten.
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  function log(state,item,action,label,detail) {
    const {id,code,title,status,version} = item;
    const row = {seq:state.history.length+1,id,code,title,action,label,detail,status,version};
    return {...state, history:[freeze(row),...state.history]};
  }
  function verify(item,policy) {
    const {id,index,version,caseLabels} = item;
    const choice = policies(id).find(x => x.id === policy);
    if (!choice || !DNA.rules[index]?.includes(policy) || DNA.spec[index]?.id !== id ||
        !Number.isInteger(version) || version < 1 || version > 999) return null;
    const {cases,ok} = DNA.run(index,policy,version);
    const check = (label,indices) => ({
      label, ok:indices.every(i => cases[i]),
      detail:indices.map(i => caseLabels[i]+'：'+(cases[i]?'通过':'未通过')).join('；')
    });
    // Price checks both directions of a price change. The other two test two owners.
    const checks = [
      {label:'静态检查',ok:true,detail:'“'+choice.label+'”匹配当前场景，版本和规则格式有效。'},
      check('隔离业务验证',id === 'price' ? [0] : [0,2]),
      check('问题复测',id === 'price' ? [1,2] : [1])
    ];
    return {...item,policy,after:choice.detail,checks,cases,status:ok?'ready':'failed'};
  }

  function patrol(state) {
    let passed = 0, total = 0, count = 0;
    for (const item of state.items) {
      const last = state.memory.find(row => row.id === item.id);
      if (!last) continue;
      const {cases} = DNA.run(item.index,last.policy,last.version);
      count++;
      total += cases.length;
      passed += cases.filter(Boolean).length;
    }
    const site = {id:'site',code:'SITE',title:'商城巡检',version:0,status:'checked'};
    return log(state,site,'patrol','完成模拟巡检',
      '复查了 '+count+' 条当前已发布规则，'+passed+'/'+total+' 项用例通过。未改变问题状态或发布版本。');
  }

  // A rejected command never changes state. A test failure is a completed, audited command.
  function step(state,action,id,arg) {
    if (action === 'patrol') return id === 'site' && arg === undefined ? patrol(state) : null;
    const item = state.items.find(x => x.id === id);
    if (!item || (arg !== undefined && action !== 'repair' && action !== 'approve')) return null;
    const {status,index,version,policy,code,title,cases} = item;
    let next = {...item}, memory = state.memory, label, detail;
    switch (action) {
      case 'repair':
      case 'retest': {
        if (index === null) return null;
        const reuse = action === 'retest';
        const last = memory.find(m => m.id === id);
        if (reuse) {
          if (status !== 'fixed' || !last || version >= 999) return null;
          next.version++;
        } else if (!['open','failed','rollback'].includes(status)) return null;
        const selected = reuse ? last.policy : arg === undefined ? DNA.spec[index].good : arg;
        next = verify(next,selected);
        if (!next) return null;
        const name = policies(id).find(x => x.id === selected).label;
        const prefix = reuse ? '复用 v'+last.version+' 的规则' : '验证方案';
        const failed = next.checks.filter(x => !x.ok).map(x => x.label);
        label = failed.length ? '验证失败，已阻止发布' : reuse ? '新版本复测通过' : '验证通过，待批准';
        detail = prefix+'“'+name+'”。'+(failed.length ? failed.join('、')+'未通过，已发布版本不变。' : '三项验证通过，等待店主批准。');
        break;
      }
      case 'approve': {
        if (status !== 'ready' || (arg !== undefined && arg !== 'healthy' && arg !== 'fault')) return null;
        if (item.checks.length !== 3 || !item.checks.every(x => x.ok) || !cases.every(Boolean)) return null;
        if (arg === 'fault') {
          next.status = 'rollback';
          label = '发布异常，已自动回滚';
          detail = '店主批准后，模拟健康检查未通过。已恢复发布前的状态，未新增规则。';
        } else {
          next.status = 'fixed';
          next.live = policy;
          memory = [{id,code,title,version,policy,rule:item.after,cases},...memory];
          label = '已批准并发布';
          detail = '模拟健康检查通过，已记录 v'+version+' 规则：'+item.after;
        }
        break;
      }
      case 'undo': {
        if (status !== 'fixed') return null;
        const pos = memory.findIndex(m => m.id === id && m.version === version);
        if (pos === -1) return null;
        memory = memory.filter((_,i) => i !== pos);
        const previous = memory.find(m => m.id === id);
        next.status = 'rollback';
        next.live = previous?.policy ?? null;
        label = '店主撤回发布';
        detail = '已移除 v'+version+' 新增的规则，'+(previous ? '恢复到 v'+previous.version+'。' : '恢复到首次修复前的状态。');
        break;
      }
      case 'accept':
      case 'dismiss':
        if (status !== 'open' && status !== 'failed') return null;
        next.status = action === 'accept' ? 'accepted' : 'dismissed';
        label = action === 'accept' ? '已接受风险' : '已标记为误报';
        detail = '店主根据现有证据作出决定，未发布改动。可重新打开复核。';
        break;
      case 'reopen':
        if (status !== 'accepted' && status !== 'dismissed') return null;
        next.status = 'open';
        next.checks = [];
        next.cases = [];
        next.policy = null;
        if (index !== null) next.after = policies(id)[0].detail;
        label = '已重新打开';
        detail = '撤销上次人工决定，等待重新处理。';
        break;
      default: return null;
    }
    const items = state.items.map(x => x === item ? next : x);
    return log({items,memory,history:state.history},next,action,label,detail);
  }

  function seed() {
    const items = templates.map(x => ({
      ...x, status:'open',version:1,policy:null,live:null,checks:[],cases:[],
      after:x.after ?? policies(x.id)[0].detail
    }));
    let state = {items,history:[],memory:[]};
    for (const item of items) {
      state = log(state,item,'discover','发现待核对问题',item.summary);
      if (item.id === 'order' || item.id === 'saved') {
        state = step(step(state,'repair',item.id),'approve',item.id,'healthy');
      }
    }
    state = step(state,'accept','notice');
    state = step(state,'dismiss','preview');
    return freeze(step(state,'retest','order'));
  }
  const initial = seed();

  // Persist only a bounded command log. Rebuild every displayed string and result locally.
  const limit = 2048;
  function create(saved) {
    let state = initial, actions = [], invalid = false;
    function reset() { state = initial; actions = []; invalid = false; }
    function act(action,id,arg) {
      if (invalid || actions.length >= limit) return false;
      const candidate = step(state,action,id,arg);
      if (!candidate) return false;
      state = freeze(candidate);
      actions.push(arg === undefined ? [action,id] : [action,id,arg]);
      return true;
    }
    if (saved?.v === 1 && Array.isArray(saved.actions) && saved.actions.length <= limit) {
      for (const row of saved.actions) {
        if (!Array.isArray(row) || row.length < 2 || row.length > 3 ||
            !row.every(x => typeof x === 'string') || !act(...row)) {
          reset();
          invalid = true;
          break;
        }
      }
    } else if (saved != null) invalid = true;
    return {
      get state() { return state; },
      get full() { return actions.length >= limit; },
      get invalid() { return invalid; },
      act,reset,
      save:() => ({v:1,actions:actions.map(row => [...row])})
    };
  }
  return Object.freeze({create,policies,limit});
})();
