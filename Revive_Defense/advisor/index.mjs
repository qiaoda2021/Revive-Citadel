// Input comes from an authenticated /defense read. Never traverse latest,
// serialize the original response, or accept a policy/control object.
const kinds = ['request', 'egress', 'rate', 'cooldown', 'concurrency', 'busy', 'capacity'];
const validCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 50_000;
const field = (obj, name) => Object.getOwnPropertyDescriptor(obj, name)?.value;
const isRecord = obj => obj !== null && typeof obj === 'object' && !Array.isArray(obj);
const invalid = () => { throw new TypeError('防护汇总无效，请重新读取记录。'); };

// Build a fresh object even if the caller passed an already projected summary.
function aggregate(feed) {
  if (!isRecord(feed)) invalid();
  const hours = field(feed, 'hours'), total = field(feed, 'total');
  const raw = field(feed, 'counts'), truncated = field(feed, 'truncated');
  if (![6, 24].includes(hours) || !validCount(total) || typeof truncated !== 'boolean' ||
      !isRecord(raw)) invalid();
  const counts = {};
  let sum = 0;
  for (const kind of kinds) {
    const n = field(raw, kind);
    if (!validCount(n)) invalid();
    counts[kind] = n;
    sum += n;
  }
  if (sum !== total) invalid();
  return Object.freeze({ hours, total, counts: Object.freeze(counts), truncated });
}

// Pure snapshot for the caller's private, per-store baseline. No storage here.
export function saveBaseline(feed) {
  const summary = aggregate(feed);
  const now = field(feed, 'now'), profile = field(feed, 'profile');
  if (!Number.isSafeInteger(now) || now < 0 || now > 8_640_000_000_000_000 ||
      !['normal', 'guarded'].includes(profile)) invalid();
  return Object.freeze({ ...summary, now, profile });
}

function comparison(current, baseline) {
  if (current.truncated) return '记录有缺失，无法判断本时段的完整情况。';
  if (baseline === undefined) return '仅统计拦截次数，无法推算受影响人数。';
  let prior;
  try { prior = saveBaseline(baseline); }
  catch { return '基线无效，未比较。'; }
  if (prior.truncated) return '基线记录有缺失，未比较。';
  if (prior.hours !== current.hours) return '基线时长不同，未比较。';
  if (prior.profile !== current.profile) return '两次读取时的防护模式不同，未比较。';
  // history.read uses BETWEEN, inclusive at both ends.
  if (prior.now >= current.now - current.hours * 3_600_000) return '基线须早于本时段且不重叠。';
  const delta = current.total - prior.total;
  const diff = delta === 0 ? '持平' : (delta > 0 ? '多' : '少') + Math.abs(delta) + '次';
  return '与基线的' + prior.total + '次相比，拦截次数' + diff + '。仅比较两个时段。';
}

// Only the next step can vary. An egress veto always takes priority.
function plan({ counts: c, total, truncated }) {
  if (!total) return truncated
    ? ['留存记录中未见拦截。', { history: '请先检查记录是否完整，再核对顾客反馈。' }]
    : ['本时段未记录到拦截。', { observe: '如有顾客反馈失败，请核对店铺业务记录和服务状态。' }];
  if (c.egress) return ['商城列表有' + c.egress + '次响应未交付。', {
    access: '请先核对商城列表中的订单归属和查看权限。',
    browse: '请用测试账号确认顾客能正常浏览，且只能看到自己的订单。'
  }];
  const pressure = c.busy + c.capacity;
  if (pressure) return ['防护入口繁忙，有' + pressure + '次访问暂未放行。', {
    load: '请核对同一时段的服务负载和可用容量。',
    retry: '请确认顾客稍后能否正常访问，下单前先核对已有订单。'
  }];
  const limited = c.rate + c.cooldown + c.concurrency;
  if (limited) return ['有' + limited + '次访问受限，顾客可能需要稍后重试。', {
    limits: '请核对受限时段和操作类型，确认正常顾客是否受影响。',
    shared: '请排查多人共用网络造成的误拦，再决定是否需要演练调整。'
  }];
  return ['有' + c.request + '次请求未通过入口校验。', {
    format: '请核对被拒请求的状态码和店铺支持的请求格式。',
    entry: '请用测试账号核对顾客反馈的页面入口和操作步骤。'
  }];
}

function selection(result, options) {
  const choice = isRecord(result) && field(result, 'choice');
  if (typeof choice !== 'string' || Reflect.ownKeys(result).length !== 1 || !Object.hasOwn(options, choice))
    throw Error('复核未完成。');
  return choice;
}

export async function advise(feed, { review, baseline } = {}) {
  const current = saveBaseline(feed);
  const [impact, options] = plan(current);
  const evidence = '近' + current.hours + '小时记录' + current.total + '次拦截。' +
    comparison(current, baseline);
  const next = Object.values(options)[0];
  if (review === undefined || !current.total || current.truncated)
    return { source: 'local', impact, next, evidence };
  try {
    const choice = selection(await review(aggregate(current)), options);
    return { source: 'ai', impact, next: options[choice], evidence };
  } catch { /* Provider errors may contain private data. */ }
  return { source: 'fallback', impact, next, evidence };
}

// A store-owned completion function supplies transport and model settings.
// No keys, endpoint, environment access, or HTTP client in this module.
export function deepSeekReview(complete) {
  return async input => {
    const facts = aggregate(input);
    if (facts.truncated || !facts.total) invalid();
    const [, options] = plan(facts);
    const reply = await complete({
      stream: false, max_tokens: 64, thinking: { type: 'disabled' },
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: '依据拦截汇总为店主选择一项核查建议。只返回 JSON 对象，唯一字段 choice 填下列选项的英文键名。' + JSON.stringify(options) },
        { role: 'user', content: JSON.stringify(facts) }
      ]
    });
    const first = reply?.choices?.[0];
    const content = first?.message?.content;
    if (first?.finish_reason !== 'stop' || typeof content !== 'string' || content.length > 256)
      throw Error('复核未完成。');
    let result;
    try { result = JSON.parse(content); }
    catch { throw Error('复核未完成。'); }
    return { choice: selection(result, options) };
  };
}
