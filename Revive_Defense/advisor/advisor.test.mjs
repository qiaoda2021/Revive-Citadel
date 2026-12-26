import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPolicy } from '../policy.mjs';
import { createHistory } from '../history.mjs';
import { advise, saveBaseline, deepSeekReview } from './index.mjs';

const kinds = ['request', 'egress', 'rate', 'cooldown', 'concurrency', 'busy', 'capacity'];
const now = 1_800_000_000_000;
const before = now - 6 * 3_600_000 - 1;
function sample(values = {}, changes = {}) {
  const counts = Object.fromEntries(kinds.map(k => [k, values[k] ?? 0]));
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { hours: 6, now, profile: 'normal', total, counts, truncated: false, ...changes };
}
const response = (content, finish_reason = 'stop') => ({ choices: [{ message: { content }, finish_reason }] });

test('真实内存策略与防护历史只产生拦截建议，不改版本、审批草案或历史', async t => {
  const history = createHistory();
  t.after(history.close);
  const { admit, control } = createPolicy({ onEvent: history.record, now: () => 0 });
  const draft = control.prepare();
  admit('fixture', 'read').finish(502, 'egress');
  admit('fixture', 'write').finish(503);
  admit('fixture', 'invalid').finish(400, 'request');
  const policy = control.snapshot();
  const at = Date.now();
  const historyBefore = history.read(24, at);
  const feed = { now: at, hours: 24, profile: policy.profile, ...historyBefore };
  const original = structuredClone(feed);
  const local = await advise(feed);
  assert.deepEqual(Object.keys(local).sort(), ['evidence', 'impact', 'next', 'source']);
  assert.equal(local.source, 'local');
  assert.match(local.impact, /商城列表有1次/);
  assert.match(local.evidence, /近24小时记录2次/);
  const ai = await advise(feed, { review: async () => ({ choice: 'browse' }) });
  assert.deepEqual(ai, { ...local, source: 'ai', next: '请用测试账号确认顾客能正常浏览，且只能看到自己的订单。' });
  assert.deepEqual(feed, original);
  assert.deepEqual(history.read(24, at), historyBefore);
  assert.deepEqual(control.snapshot(), policy);
  // The exact proposal still works. Only this test invokes approval.
  assert.equal(control.approve(draft), 2);
});

test('七类记录有对应模板，入口繁忙和限流分开，使用全部计数', async () => {
  for (const [kind, match, choice] of [
    ['egress', /响应未交付/, 'access'], ['request', /入口校验/, 'entry'],
    ['rate', /访问受限/, 'limits'], ['cooldown', /访问受限/, 'shared'],
    ['concurrency', /访问受限/, 'limits'], ['capacity', /繁忙/, 'retry'], ['busy', /繁忙/, 'load']
  ]) {
    const result = await advise(sample({ [kind]: 1 }), { review: () => ({ choice }) });
    assert.equal(result.source, 'ai');
    assert.match(result.impact, match);
  }
  const mixed = sample({ busy: 3, capacity: 7, rate: 9, request: 50, cooldown: 100 });
  const result = await advise(mixed);
  assert.match(result.impact, /10次访问/);
  assert.match(result.evidence, /169次拦截/);
  assert.match((await advise(sample({ rate: 1, cooldown: 4, concurrency: 9 }))).impact, /14次访问/);
});

test('DeepSeek 复核只取得白名单汇总，忽略明细、账号、域名和未知字段', async () => {
  const feed = sample({ rate: 8 }, { account: 'private-value', url: 'private-url' });
  feed.counts.note = 'private-note';
  Object.defineProperty(feed, 'latest', { get() { throw Error('禁止读取明细'); } });
  const expected = { hours: 6, total: 8, counts: sample({ rate: 8 }).counts, truncated: false };
  const baseline = saveBaseline(feed);
  assert.deepEqual(baseline, { ...expected, now, profile: 'normal' });
  let outgoing, seen;
  const complete = async body => {
    outgoing = body;
    return response('{"choice":"shared"}');
  };
  const review = async data => {
    seen = data;
    return deepSeekReview(complete)(data);
  };
  const answer = await advise(feed, { review });
  assert.deepEqual(seen, expected);
  assert.ok(Object.isFrozen(seen) && Object.isFrozen(seen.counts));
  assert.equal(answer.source, 'ai');
  assert.match(answer.next, /共用网络/);
  assert.deepEqual(Object.keys(outgoing).sort(), ['max_tokens', 'messages', 'response_format', 'stream', 'thinking']);
  assert.equal(outgoing.messages.length, 2);
  assert.deepEqual(JSON.parse(outgoing.messages[1].content), expected);
  assert.doesNotMatch(JSON.stringify([outgoing, answer]), /private-|1800000000000|normal/);
});

test('模型超时、越权指令、未知选项、额外字段及不完整响应均降级，不转述原文', async () => {
  const feed = sample({ egress: 1, rate: 4 });
  const fallback = { ...await advise(feed), source: 'fallback' };
  for (const reply of [
    null, response('{"choice":"browse"}', 'length'), response('private-value'),
    response('{"choice":"browse","action":"approve"}'), response('{"choice":"limits"}'),
    response('{"choice":"__proto__"}'), response('{"choice":["access"]}'),
    response(' '.repeat(257) + '{"choice":"access"}')
  ]) {
    assert.deepEqual(await advise(feed, { review: deepSeekReview(async () => reply) }), fallback);
  }
  for (const review of [
    async () => { throw new Error('private-timeout'); }, () => 'browse',
    () => ({ choice: 'browse', text: 'private-value' }), () => Object.create({ choice: 'access' })
  ]) assert.deepEqual(await advise(feed, { review }), fallback);
});

test('无记录和记录截断时不外发，不把缺失当安全', async () => {
  let calls = 0;
  const review = () => { calls++; };
  for (const feed of [sample(), sample({}, { truncated: true }), sample({ busy: 4 }, { truncated: true })]) {
    const result = await advise(feed, { review, baseline: sample({ rate: 9 }, { now: before }) });
    assert.equal(result.source, 'local');
    if (feed.truncated) {
      assert.match(result.evidence, /缺失/);
      assert.doesNotMatch(result.evidence, /相比/);
    }
    assert.doesNotMatch(result.impact, /安全|没有风险/);
  }
  assert.equal(calls, 0);
});

test('同店已保存的等长基线可比较，拒绝重叠边界、截断、模式或时长不同及无效基线', async () => {
  const feed = sample({ request: 7 });
  for (const [rate, change] of [[0, /多7次/], [7, /持平/], [11, /少4次/]]) {
    const baseline = JSON.parse(JSON.stringify(saveBaseline(sample({ rate }, { now: before }))));
    assert.match((await advise(feed, { baseline })).evidence, change);
  }
  for (const [changes, match] of [
    [{ now: before + 1 }, /不重叠/], [{ now: now + 1000 }, /不重叠/],
    [{ truncated: true }, /缺失/], [{ profile: 'guarded' }, /模式不同/],
    [{ hours: 24 }, /时长不同/], [{ counts: null }, /无效/]
  ]) {
    const baseline = sample({ rate: 9 }, { now: before, ...changes });
    const result = await advise(feed, { baseline });
    assert.match(result.evidence, match);
    assert.doesNotMatch(result.evidence, /相比/);
  }
});

test('当前汇总缺失、计数异常、伪造分组或时段无效时停止，不能假装为零', async () => {
  let calls = 0;
  for (const feed of [
    null, {}, sample({}, { counts: {} }), sample({}, { counts: Object.create(sample().counts) }),
    sample({ rate: 0.2 }), sample({ request: -1, busy: 2 }), sample({ rate: 50_001 }),
    sample({ busy: '1' }), sample({ capacity: NaN }), sample({ request: 1 }, { total: 2 }),
    sample({}, { hours: '6' }), sample({}, { hours: 12 }), sample({}, { truncated: 'false' }),
    sample({}, { profile: 'bogus' }), sample({}, { now: Infinity })
  ]) await assert.rejects(advise(feed, { review: () => calls++ }), /防护汇总无效/);
  assert.equal(calls, 0);
});

test('离线 CLI 只读标准输入，可输出基线，拒绝参数密钥和过长输入且错误不回显', () => {
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const run = (input, ...args) => spawnSync(process.execPath, [cli, ...args], {
    input, encoding: 'utf8', windowsHide: true,
    env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}
  });
  const old = run(JSON.stringify(sample({ request: 3 }, { now: before })), '--baseline');
  assert.equal(old.status, 0);
  const feed = sample({ request: 4 });
  const result = run(JSON.stringify({ feed, baseline: JSON.parse(old.stdout) }));
  assert.equal(result.status, 0);
  assert.match(JSON.parse(result.stdout).evidence, /多1次/);
  assert.equal(JSON.parse(run(JSON.stringify(feed)).stdout).source, 'local');
  for (const failed of [run('private-value'), run(' '.repeat(131073)), run('{}', '--key', 'private-value')]) {
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.doesNotMatch(failed.stderr, /private-value/);
  }
});
