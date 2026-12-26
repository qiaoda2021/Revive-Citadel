# 店主只读分析

[index.mjs](index.mjs) 只处理已有的拦截汇总。它不主动联网、不读文件、环境变量或密钥，也不持有策略控制对象。默认使用本地模板。复核只能在当前类别的两条核查建议中选择一条。顾客影响和统计证据始终在本地生成。

## 接入

调用方先通过 [defend.mjs](../defend.mjs) 已验证店主身份的 `GET /api/revive/defense?hours=6` 或 `hours=24` 读取汇总。读取失败时显示不可用，不能传入虚构空记录。浏览器做本地展示只需要下列调用。

```js
import { advise } from './advisor/index.mjs';
const { source, impact, next, evidence } = await advise(feed);
```

服务端如需模型复核，应由店主主动触发，按原会话逐次校验店主身份，从受信服务获取当前站点汇总，不能信任浏览器提交的计数或角色。调用完成后再次核验会话。页面定时刷新不能触发外发。退出、切换时段或切换账号后清空旧结果。

独立服务已在 [pipe.mjs](../runtime/pipe.mjs) 组装分析函数。启用分析的实例会在防护响应的 `analysis` 字段附上本地结论，浏览器可以直接显示，无需再次运行模块。主动复核经 `POST /api/revive/defense-review` 单独请求，模型调用由店铺侧 [review.mjs](../runtime/review.mjs) 负责。以下示例说明函数边界。

```js
import { advise, deepSeekReview, saveBaseline } from './advisor/index.mjs';

// earlierFeed 与 feed 来自同一家店。此函数只返回可序列化的快照。
const baseline = saveBaseline(earlierFeed);
const local = await advise(feed, { baseline });
// 只有店主明确选择 AI 复核且已启用模型时，才在店铺服务执行下一行。
const checked = await advise(feed, { baseline, review: deepSeekReview(complete) });
```

结果只有 `{source, impact, next, evidence}`。后三项为中文短句，分别显示顾客影响、建议核查步骤和证据。界面用 `textContent` 显示。根据 `source` 标明来源。

| 来源 | 含义 |
| --- | --- |
| `local` | 本地分析。未注入复核函数、记录为零或记录有缺失时使用，不调用模型 |
| `ai` | 复核返回适用于当前拦截类别的建议编号 |
| `fallback` | 复核失败或输出无效，仅显示本地分析 |

## 数据和基线

输入使用 `now` 毫秒时间戳、`hours` 时长、读取时的 `profile` 防护模式、`total` 总次数、`counts` 七类次数及 `truncated` 缺失标记。计数须为非负整数，合计须等于总数，最多 50,000 次。使用整个窗口的汇总，不读取 `latest` 最近 100 条明细。当前汇总无效会抛出通用错误。缺失记录可能来自保留上限或未能入库的事件。

`saveBaseline(feed)` 仅提取上述六个字段。调用方如需保存，应按已核实的站点身份隔离存放，读回时传给 `baseline`。防护接口没有站点标识，模块本身无法判断两个汇总是否同店。仅比较时长相同、两次读取时防护模式相同、记录均未标记缺失的两个时段。[历史查询](../history.mjs) 包含起止两端，基线结束时间必须早于当前窗口起点，至少相隔 1 毫秒。基线缺失、无效或不可比时仍显示当前结果。

比较只描述两段留存记录的次数差。拦截次数无法推算顾客数、总访问量或误拦比例。仅凭这两个时段无法确认持续趋势、完整观察时间或策略效果。任何调整仍须单独演练和人工批准。这里不调用 `prepare`、`approve`、`undo` 或商城规则接口。

## 店铺侧模型接口

`review(summary)` 只收到重新构造并冻结的 `{hours, total, counts, truncated}`，不含站点、时间戳、基线、防护模式、地址、账号、凭据或原始事件。返回对象必须只有一个字符串字段 `choice`。若多个类别同时出现，按表自上而下选取第一行。其他行的选项无效。

| 计数大于零 | 本地默认 | 另一条可选建议 |
| --- | --- | --- |
| `egress` | `access` 核对订单归属与查看权限 | `browse` 测试账号复查浏览和订单隔离 |
| `busy`、`capacity` 任一 | `load` 检查负载与容量 | `retry` 核对恢复状况和已有订单 |
| `rate`、`cooldown`、`concurrency` 任一 | `limits` 核对时段和操作 | `shared` 排查共用网络误拦 |
| `request` | `format` 核对状态码及请求格式 | `entry` 验证页面入口与步骤 |

`deepSeekReview(complete)` 把店铺侧的异步函数包装成上述 `review`。传给 `complete(body)` 的对象如下，系统消息包含当前可用选项，用户消息只包含白名单汇总的 JSON 字符串。

```js
{
  stream: false, max_tokens: 64, thinking: { type: 'disabled' },
  response_format: { type: 'json_object' },
  messages: [
    { role: 'system', content: '固定任务说明和本次可选模板' },
    { role: 'user', content: JSON.stringify(summary) }
  ]
}
```

网络传输属于店铺服务。`complete` 负责选择已启用的可信模型配置、补上 `model`、请求认证、限频、超时、中止、禁止重定向、限制响应大小和解析外层 JSON。现有 [settings.mjs](../../Citadel_Workbench/live/settings.mjs) 的 `models.current()` 只应在店铺服务内部使用。[checks.mjs](../../Citadel_Workbench/live/checks.mjs) 的内容检查只返回内容风险等级，不能代替这里的模板选择。代理和浏览器都不需要模型密钥。

下例模拟一次商城响应拦截的复核，完全离线。

```js
const complete = async body => ({
  choices: [{ finish_reason: 'stop', message: { content: '{"choice":"browse"}' } }]
});
```

包装函数要求首条响应正常结束，从 `choices[0].message.content` 取出不超过 256 个字符的字符串，用 `JSON.parse` 解析，并核对唯一字段和允许的编号。调用报错、输出无效或额外字段都会使 `advise` 返回 `fallback`。不展示模型原文和服务错误。

## 本机离线复验

在项目根目录用 Node 24 执行。测试使用内存数据库与模拟模型响应，不调用线上服务。

```powershell
node --test .\Revive_Defense\advisor\advisor.test.mjs
```

[cli.mjs](cli.mjs) 仅从标准输入读取最多 128 KiB 的 UTF-8 JSON。可传一份已获授权的防护汇总，或 `{"feed":当前汇总,"baseline":同店旧汇总}` 结构的对象。加 `--baseline` 时仅输出当前汇总的可保存快照。命令行不接受密钥、路径或模型参数。以下为虚构示例。

```powershell
$sample = '{"now":1800000000000,"hours":6,"profile":"normal","total":3,"truncated":false,"counts":{"request":2,"egress":1,"rate":0,"cooldown":0,"busy":0,"capacity":0,"concurrency":0}}'
$sample | node .\Revive_Defense\advisor\cli.mjs
$sample | node .\Revive_Defense\advisor\cli.mjs --baseline
```
