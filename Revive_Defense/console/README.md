# Revive 店主安全控制台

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

测试用超出范围的时段筛选触发实际拦截。可在测试前设置 `$env:REVIVE_CONSOLE_SHOTS='1'`，截图写到本次新建的系统临时目录。

## 主控集成

- `/revive` 对应 `index.html`，`/revive/app.css` 与 `/revive/app.js` 对应同名文件。沿用同源 CSP 和 `Cache-Control: no-store`。这三条路径与现有工作台重叠，正式接入时需协调原店铺登录入口和静态路由。预览脚本仅供本机验收。
- 控制台仅发同源 GET。先查 `/api/revive/session` 的店主角色及 `X-Revive-Defense: 1`，再读 `/api/revive/defense?hours=24` 或 `hours=6`。代理须逐次验证店主会话。登录、切换账号和退出仍由店铺处理。
- 前台每 5 秒刷新，切后台清空记录，返回后重新核验。统计使用代理的分类计数，明细最多 100 条。业务拒绝和服务故障无独立计数，页面仅解释如何区分。未接入策略写操作。
