# Revive 店主安全控制台

## 双击体验本地分析

Windows 双击 [analysis-preview.cmd](analysis-preview.cmd)。需要本机 Edge、Node 24 和 Playwright。启动器优先使用用户目录下 `revive-tools` 中的 Node 24.22.1 和 Playwright，也可使用已配置好的本机环境。不会下载安装依赖。

窗口顶部标有“本机临时演示”。程序用虚构店主登录隔离店铺，尝试一次不支持的 12 小时筛选。代理会实际拒绝该请求并记录 1 次 HTTP 400。切换近 6 小时和近 24 小时，可查看顾客影响、下一步和判断依据。页面只给店主成功读取的记录附加本地分析，未连接线上店铺或外部模型。关闭控制台标签页即可结束并清理本次实例。

按下方 PowerShell 示例配置环境后，可运行 `node --test .\Revive_Defense\console\analysis-preview.test.cjs` 验证桌面和手机预览。

## 原始空记录预览

从项目根目录在 PowerShell 运行，使用 Node 24.22.1、本机 Edge 和 Playwright。

```powershell
$env:Path = "$HOME\revive-tools\node-v24.22.1-win-x64;$env:Path"
$env:NODE_PATH = "$HOME\revive-tools\node_modules"
node .\Revive_Defense\console\preview.cjs
```

预览调用 `startLab()`，仅访问本机临时店铺。第一页用虚构账号在原店铺完成店主登录，第二页打开同源 `/revive`。仅第二页替换三个静态响应，API 仍经过代理。初始无拦截记录。关闭整个预览窗口结束并清理实例。

```powershell
node --test .\Revive_Defense\console\console.test.cjs
```

测试用超出范围的时段筛选触发实际拦截。另有三项浏览器测试使用本机模拟响应，核对主动复核、手机布局、账号切换和异常处理，不调用外部模型。可在测试前设置 `$env:REVIVE_CONSOLE_SHOTS='1'`，截图写到本次新建的系统临时目录。

## 主控集成

- `/revive` 对应 `index.html`，`/revive/app.css` 与 `/revive/app.js` 对应同名文件。沿用同源 CSP 和 `Cache-Control: no-store`。这三条路径与现有工作台重叠，正式接入时需协调原店铺登录入口和静态路由。预览脚本仅供本机验收。
- 自动刷新仅发同源 GET。先查 `/api/revive/session` 的店主角色及 `X-Revive-Defense: 1`，再读 `/api/revive/defense?hours=24` 或 `hours=6`。代理须逐次验证店主会话。登录、切换账号和退出仍由店铺处理。
- 前台每 5 秒刷新，切后台清空记录，返回后重新核验。统计使用代理的分类计数，明细最多 100 条。业务拒绝和服务故障无独立计数，页面仅解释如何区分。未接入策略写操作。

## 防护分析

记录响应可附带 `analysis`。当 `source` 为 `local` 且 `impact`、`next`、`evidence` 均为有效短文本时，显示顾客影响、下一步和判断依据。单项最长 300 个 UTF-16 码元，仅按纯文本显示。旧接口缺少分析时保留原布局。

仅当店主会话的 `ai === true` 且本时段统计完整、拦截数大于零，才显示“用 AI 复核”。店主点击后，浏览器向同源 `/api/revive/defense-review` 发一次 POST。请求头 `X-Revive-User` 携带当前店主编号，JSON 正文只含 `hours`、`latestId` 和 `total`。服务端须复核身份与数据一致性，向 DeepSeek 发送的店铺数据仅限分类统计。复核结果不改变防护策略。

复核来源为 `ai` 时标记“AI 复核”，`fallback` 或 `local` 显示本地分析。过期时提示刷新，次数受限时提示稍后再试，其他异常保留本地结果。身份失效或权限不足立即清屏。轮询未见变化时保留复核结果，切换账号、时段或记录更新后清除旧结果并取消等待。取消页面等待无法撤回已发出的请求。
