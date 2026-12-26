# Revive 工作台 · 本地开发记录

**模拟工单已上线**　2026-12-26 10:08（北京时间）发布 `f1f7d08f`。[模拟工单](https://39.109.58.35/revive#samples) 提供 12 张公开虚构工单。搜索 `DEMO-01` 可看到两张，按“已完成”筛选后剩一张，CSV 和 JSON 仅导出匹配结果。数据定义在 [samples.js](samples.js)。本轮共 33 项测试通过，见[上线与回退记录](releases/f1f7d08f/上线记录.md)。

**发布更新**　2026-12-25 19:37（北京时间），经站主授权，预览版 `f2d12380` 已发布到 [线上工作台](https://39.109.58.35/revive)。[发布与回退记录](releases/f2d12380/上线记录.md) 包含线上验收结果。下文保留发布前的本地开发记录。

2026-12-25，接续根目录 HANDOFF.md。双击 [最新预览](preview/revive.html) 可在本机演示。建议从总览的“查看修复方案”开始，选择批准模拟发布，勾选异常选项后确认，即可体验自动撤回。重新验证再批准，可在业务记忆中查看已生效版本。

| 文件 | 用途 |
| --- | --- |
| [preview/revive.html](preview/revive.html) | 本轮可交互的单文件工作台 |
| [preview/https.conf](preview/https.conf) 和 [preview/SHA256SUMS](preview/SHA256SUMS) | 预览配套配置和校验值，仅在本地生成 |
| [桌面总览](preview/proof/home.png) · [手机总览](preview/proof/phone.png) · [英文审批](preview/proof/approval-en.png) | Edge 截图 |
| [revive.html](revive.html) | 原交接成品，SHA-256 以 1d216c86 开头 |
| [backup/1d216c86.zip](backup/1d216c86.zip) | 修改前完整工作台，23 个文件均已核验。需要比对时解压到独立目录 |

## 在本机复验

从项目根目录运行 `.\Citadel_Workbench\verify.cmd`。脚本在当前进程中加载工具、构建到 `preview/`，然后运行模型、构建和浏览器测试。交接版 HTML、配置、原截图及集团展示官网保留原样。测试使用临时浏览器配置并阻止 HTTP 和 HTTPS 外连。

本机便携工具位于 `%USERPROFILE%\revive-tools`，包括 Node 24.22.1、npm 11.19.1、MinGit 2.56.0.windows.4、Playwright 1.62.1 和 sharp 0.35.6。浏览器使用已安装的 Microsoft Edge。未修改系统 PATH。若需单独执行，在项目根目录用 PowerShell 运行以下命令。

~~~powershell
$deps = Join-Path $HOME 'revive-tools'
$env:Path = "$deps\node-v24.22.1-win-x64;$deps\mingit\cmd;$env:Path"
$env:NODE_PATH = Join-Path $deps 'node_modules'
Set-Location .\Citadel_Workbench
node build.mjs
node --test build.test.cjs model.test.cjs workspace.test.cjs legacy.test.cjs
node shot.cjs
~~~

`shot.cjs` 只更新 `preview/proof/` 下的同名截图。根目录迁移清单记录原快照，不随本轮源文件变更更新。继续保留旧版构建输入校验、SiteDNA 规则引擎、内联脚本白名单和原路由。

## 本轮复验

- 工作台 31 项通过，含模型 10 项、构建与脚本白名单 2 项、订单审批和撤回等浏览器流程 11 项、原有检查和工具 8 项。
- 关联测试在独立副本内通过 15 项，覆盖原官网、监控和商城。原项目中的测试截图未改动。
- 浏览器采用 Edge 无头模式，验证中英文和 320 至 1440 像素的代表性窗口宽度。登录仅核对角色入口和跳转目标。未使用真实账号、真实商城数据或服务器。
- 操作记录最多保存 2,048 次。达到上限时先导出报告，再确认重置。损坏记录不会被普通操作覆盖。其他标签已改动记录时，本页可导出后刷新，不自动合并。报告不能导入恢复。
- 文件预览、不同浏览器和线上地址的记录可能相互独立。模拟巡检、流量数据、审批和撤回只用于演示。未做生产部署、服务端权限联调、TLS 或线上回退验收。
