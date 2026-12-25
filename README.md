# Revive · Citadel

Revive 为店主和小团队演示内容检查、发送前检查、业务规则验证、审批和撤回。Citadel 是集团展示官网，SiteDNA 用于记录和复测业务规则。

## 从工作台开始

下载或克隆仓库后，用 Edge 打开 [Citadel_Workbench/preview/revive.html](Citadel_Workbench/preview/revive.html)。在“安全总览”选择“查看修复方案”，可用模拟订单体验三重验证和异常撤回。登录链接会跳转至原商城。

工作台流量和巡检使用固定样本。审批、撤回及操作记录只影响当前浏览器中的演示状态。请使用虚构数据。

| 目录 | 内容 |
| --- | --- |
| [Citadel_Workbench](Citadel_Workbench/README.md) | 工作台源码、测试、可运行的单文件版本和 [f2d12380 发布记录](Citadel_Workbench/releases/f2d12380/上线记录.md) |
| [Citadel_Conrad](Citadel_Conrad/) | 展示官网、SiteDNA 引擎、商城与监控代码和测试 |
| [Citadel_Deploy_35](Citadel_Deploy_35/) | 构建所需的官网、旧版工作台、静态配置和历史脚本 |
| [revive-cloud-publish](revive-cloud-publish/) · [revive-cloud-v11](revive-cloud-v11/) | 两个原云端项目的工作目录快照，含 Worker、数据库迁移和旧站页面 |
| Revive_V1 至 Revive_V1_5_Ubuntu | 历代原型、离线测试和早期托管方案 |
| Citadel_Demo、Citadel_Motion、AegisLoop_机制动画 | 演示、字幕、渲染脚本和分镜工具 |

## 本地验证

构建和模型测试使用 Node.js 24。浏览器测试另需 Microsoft Edge 和 Playwright 1.62.1。Windows PowerShell 可在仓库根目录运行以下命令。如果已安装这些工具，可以跳过安装步骤。

~~~powershell
$deps = Join-Path $HOME 'revive-tools'
npm.cmd install --prefix "$deps" --save-exact playwright@1.62.1 sharp@0.35.6
$env:NODE_PATH = Join-Path $deps 'node_modules'
.\Citadel_Workbench\verify.cmd
~~~

构建脚本会更新工作台的 `preview/`。它会核对旧版输入文件及官网哈希，再同步生成 HTML、脚本白名单配置和校验清单。保留目录结构和原始文件字节。上述验证命令不会部署到服务器。

## 快照范围

- 这是 2026-12-25 的私有代码快照。两个云端目录均以普通文件纳入，原 Git 元数据和提交历史留在本机。历史交接说明反映当时的状态，当前发布版本以工作台的上线记录为准。
- 包含构建所需的非密钥托管清单。真实数据库、登录凭据和证书私钥不属于本仓库。
- `02_Local_Only/` 中的完整合成顾客样本只在本机生成。运行旧版目录测试前，在相应版本的 `03_Source/` 内执行 `node synthetic.cjs`。脚本还会重新生成该版本的 `directory-data.js`。
- 参赛文书、个人图片、第三方参考截图、视频成片与渲染缓存留在本机。历史审片页、配音页和参考图工具如需相应媒体，请在本机补齐素材或按渲染说明生成。工作台独立运行无需这些素材。
- 发布时只选择目标页面和相应的服务器配置。请勿将仓库根目录作为静态站点发布。
