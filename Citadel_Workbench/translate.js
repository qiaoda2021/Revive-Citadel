// English copy for the local model. IDs, codes, policy keys and other inputs pass through.
const deskEnglish = (() => {
  const phrases = {
    '订单详情':'Order details',
    '顾客可能看到别人的订单':'Customers may see other people’s orders',
    '顾客查看订单时，商城没有核对订单是否属于当前账号。':'The store does not check whether the order belongs to the signed-in customer.',
    '其他顾客可能看到订单中的商品和金额。':'Other customers could see the items and the order total.',
    '模拟顾客甲能正常查看自己的订单 R102。':'In the simulation, customer A can view their own order, R102.',
    '切换为模拟顾客乙后，仍能看到甲的订单 R102。':'After switching to customer B, order R102 is still visible.',
    '只要订单存在，就显示详情。':'The store shows the details of any existing order.',
    '甲能查看自己的订单':'A can view their own order',
    '乙不能查看甲的订单':'B cannot view A’s order',
    '乙能查看自己的订单':'B can view their own order',
    '只看自己的订单':'Show only the customer’s own orders',
    '只向订单所属的顾客显示详情。':'Show order details only to the customer who placed the order.',
    '关闭订单详情':'Hide all order details',
    '所有顾客都不能查看订单，包括自己的订单。':'No one can view an order, even their own.',
    '共用订单列表':'Share the order list',
    '所有顾客都能查看同一批订单。':'Every customer can view the same set of orders.',

    '商品调价':'Price changes',
    '商品调价可能改变历史订单金额':'Price changes may alter past order totals',
    '历史订单显示的是最新标价，而不是下单时的成交金额。':'Past orders show the latest price instead of the price paid at checkout.',
    '顾客看到的历史金额可能与实际付款不符。':'Order history may not match what the customer paid.',
    '模拟订单成交金额为 329 元。':'The simulated order cost ¥329 at checkout.',
    '商品涨价到 379 元后，历史订单也显示 379 元。':'When the price rises to ¥379, the past order also shows ¥379.',
    '新订单和历史订单都使用最新标价。':'New and past orders both use the latest price.',
    '新订单使用最新标价':'New orders use the latest price',
    '涨价不影响历史金额':'A price increase leaves past totals unchanged',
    '降价不影响历史金额':'A price cut leaves past totals unchanged',
    '保留下单时的金额':'Keep the checkout price',
    '历史订单保留成交金额，新订单使用最新标价。':'Keep the original total for past orders and use the latest price for new ones.',
    '统一使用最新标价':'Use the latest price for all orders',
    '新订单和历史订单都随商品调价更新。':'Apply price changes to both new and past orders.',
    '冻结所有价格':'Freeze all prices',
    '新订单和历史订单都保留原价。':'Keep the old price for both new and past orders.',

    '我的收藏':'Favorites',
    '不同顾客的收藏可能混在一起':'Customers’ favorites may be mixed together',
    '收藏列表没有按顾客账号分开显示。':'The store does not separate favorites by account.',
    '顾客可能看到他人的收藏，自己的选择也更难找到。':'Customers may see other people’s favorites and struggle to find their own.',
    '模拟顾客甲收藏了帐篷，乙收藏了营灯。':'In the simulation, customer A saved a tent and B saved a lantern.',
    '乙打开收藏列表时，帐篷和营灯同时出现。':'When B opens their favorites, both the tent and lantern appear.',
    '所有顾客共用一份收藏列表。':'All customers share one list of favorites.',
    '甲能找到自己的帐篷':'A can find their tent',
    '乙看不到甲的帐篷':'B cannot see A’s tent',
    '乙能找到自己的营灯':'B can find their lantern',
    '按账号分开收藏':'Separate favorites by account',
    '每位顾客只能看到自己收藏的商品。':'Show each customer only the items they saved.',
    '合并收藏':'Merge favorites',
    '把所有顾客的收藏放在同一份列表里。':'Combine all customers’ favorites into one list.',
    '隐藏所有收藏':'Hide all favorites',
    '所有顾客都看不到收藏，包括自己的收藏。':'No one can see any favorites, even their own.',

    '订单提醒':'Order alerts',
    '订单提醒中会显示商品名称':'Order alerts show product names',
    '顾客开启通知预览后，提醒中会出现商品名称。':'Alerts include product names when notification previews are on.',
    '如果顾客与他人共用设备，购买内容可能被看到。':'Someone sharing the device could see what the customer bought.',
    '模拟提醒中包含商品名，不含地址和电话。':'The simulated alert includes a product name but no address or phone number.',
    '顾客可在通知设置中关闭内容预览。':'Customers can turn off previews in notification settings.',
    '开启预览时，提醒会显示商品名称。':'Alerts show product names when previews are on.',
    '由店主决定是否保留商品名称。':'The store owner decides whether to keep product names in alerts.',

    '商品预览':'Product preview',
    '未上架的商品可能提前展示':'Unlisted products may appear early',
    '店员预览页面显示了尚未上架的商品。':'The staff preview showed a product that was not yet listed.',
    '如果顾客也能看到，可能提前获知新品信息。':'If customers can also see it, they may learn about the launch early.',
    '预览使用的是模拟店员账号。':'The preview used a simulated staff account.',
    '切换到模拟顾客账号后，商品未出现在列表中。':'The product was absent after switching to a simulated customer account.',
    '商品预览仅对店员开放。':'Only staff can preview products.',
    '由店主复核预览账号，无需自动改动。':'The owner can review the preview account. No automated change is needed.',

    '静态检查':'Static check',
    '隔离业务验证':'Isolated workflow test',
    '问题复测':'Issue retest',
    '通过':'Passed',
    '未通过':'Failed',
    '待修复':'Needs a fix',
    '待批准':'Awaiting approval',
    '已修复':'Fixed',
    '误报':'False positive',
    '已回滚':'Rolled back',
    '验证失败':'Checks failed',
    '商城巡检':'Store check',
    '完成模拟巡检':'Simulated store check complete',
    '发现待核对问题':'Flagged for review',
    '验证失败，已阻止发布':'Checks failed. Release blocked.',
    '新版本复测通过':'New version passed the retest',
    '验证通过，待批准':'Checks passed. Awaiting approval.',
    '发布异常，已自动回滚':'Release failed. Rolled back automatically.',
    '店主批准后，模拟健康检查未通过。已恢复发布前的状态，未新增规则。':'The simulated health check failed after approval. The previous state was restored and no rule was added.',
    '已批准并发布':'Approved and released',
    '店主撤回发布':'Owner rolled back the release',
    '已接受风险':'Risk accepted',
    '已标记为误报':'Marked as a false positive',
    '店主根据现有证据作出决定，未发布改动。可重新打开复核。':'The owner reviewed the evidence. Nothing was released. Reopen to review again.',
    '已重新打开':'Reopened',
    '撤销上次人工决定，等待重新处理。':'The previous decision was reversed. The issue is open again.'
  };

  function english(text) {
    if (typeof text !== 'string') return text;
    if (Object.hasOwn(phrases,text)) return phrases[text];
    let match = text.match(/^“(.+)”匹配当前场景，版本和规则格式有效。$/);
    if (match) return '“'+english(match[1])+'” fits this scenario. The version and rule format are valid.';
    if (/：(通过|未通过)$/.test(text)) {
      return text.split('；').map(part => part.split('：').map(english).join(': ')).join('; ');
    }
    match = text.match(/^(验证方案|复用 (v\d+) 的规则)“(.+)”。(.+)$/);
    if (match) {
      const start = match[2] ? 'Reused the '+match[2]+' rule' : 'Tested the proposed change';
      const result = match[4] === '三项验证通过，等待店主批准。'
        ? 'All three checks passed. Awaiting owner approval.'
        : 'Failed: '+match[4].split('未通过，')[0].split('、').map(english).join(', ')+'. The released version is unchanged.';
      return start+': “'+english(match[3])+'”. '+result;
    }
    match = text.match(/^模拟健康检查通过，已记录 (v\d+) 规则：(.+)$/);
    if (match) return 'Simulated health check passed. Saved the '+match[1]+' rule: '+english(match[2]);
    match = text.match(/^已移除 (v\d+) 新增的规则，恢复到 (v\d+)。$/);
    if (match) return 'Removed the '+match[1]+' rule and restored '+match[2]+'.';
    match = text.match(/^已移除 (v\d+) 新增的规则，恢复到首次修复前的状态。$/);
    if (match) return 'Removed the '+match[1]+' rule and restored the state before the first fix.';
    match = text.match(/^复查了 (\d+) 条当前已发布规则，(\d+\/\d+) 项用例通过。未改变问题状态或发布版本。$/);
    if (match) return 'Retested '+match[1]+' active '+(match[1] === '1' ? 'rule' : 'rules')+'. '+match[2]+' tests passed. Issues and releases are unchanged.';
    return text;
  }
  return english;
})();
