# Revive · Citadel

Revive 由接入现有网站请求链路的安全代理和店主控制台组成。顾客继续访问原网站。代理检查请求和响应，店主可以查看拦截原因和影响，关闭控制台不影响代理运行。仓库里的配套商城用于演示和验证防护。Citadel 是集团展示官网。

项目改动通过 [Pull Request 流程](CONTRIBUTING.md) 提交和审查。

## 先体验独立站点防护

Windows 解压站点包，双击下表中的命令文件。源码版也可使用 Node.js 24。复制启动窗口中的访问码，在本机控制台解锁。演练只访问本机样例，关闭控制台后代理仍会运行。

| 接入模式 | Windows | Node.js 24 | 如何核对 |
| --- | --- | --- | --- |
| [动态网站与 API](Revive_Defense/site/API.md) | [ApiCheck.cmd](ApiCheck.cmd) | `node Revive_Defense/site/start.mjs api` | 分别查看权限拦截、响应字段异常和原站业务拒绝 |
| [静态页面与资源](Revive_Defense/site/README.md) | [SiteCheck.cmd](SiteCheck.cmd) | `node Revive_Defense/site/start.mjs trial` | 核对批准文件、拦截改动内容及恢复后再次通过 |

已有网站可先对本机副本做只读预检。动态模式要求明确指定路径和方法，受限接口需要原网站提供私有身份查询。原站继续负责登录和业务授权。

动态演练 · [桌面](Revive_Defense/site/evidence/api-1440.png) · [手机宽度](Revive_Defense/site/evidence/api-320.png)　静态演练 · [桌面](Revive_Defense/site/evidence/site-1440.png) · [手机宽度](Revive_Defense/site/evidence/site-320.png)

## 使用配套演示工作台

Windows 双击 [Revive.cmd](Revive.cmd)；已有 Node.js 24 也可运行 `node Revive_Defense/ready/start.mjs`。程序先在隔离副本自检，再启动**仅限本机**的持久化工作台和标准防护。首次从窗口复制初始化码创建店主。新实例使用独立数据目录，不修改已有店铺。

打不开或准备迁移时，双击 [Doctor.cmd](Doctor.cmd) 检查环境、文件和用户目录权限；不启动服务，不读取用户库内容。[Check.cmd](Check.cmd) 在内存店铺演练，[Connect.cmd](Connect.cmd) 打开已有网站的接入向导。详见[使用、交接与回退说明](Revive_Defense/ready/README.md)。

店主进入「访问防护」，可对照网关近一分钟的请求、拦截和 5xx 趋势与 6/24 小时历史。账号和复核接口在持续超额且忽视重试提示时会暂缓同来源同类别的请求。见[如何看图](Citadel_Workbench/live/README.md#网关近一分钟)及[策略边界与离线验证](Revive_Defense/README.md#持续超额时的退避)。

## 启动动态工作台

1. 安装 Node.js 24。在 Windows 双击 [start.cmd](Citadel_Workbench/live/start.cmd)，或在仓库根目录运行 `node Citadel_Workbench/live/server.mjs`。
2. 打开 [本机工作台](http://127.0.0.1:4317/revive)，用启动窗口中的一次性初始化码创建店主账号。使用独立浏览器配置注册顾客，验证收藏、下单和退货。
3. 详见[本机使用说明](Citadel_Workbench/live/README.md)。数据保存在本机 SQLite 中。DeepSeek 复核为可选功能，店主可在系统设置中配置。每次使用模型前需手动勾选。

[防御程序](Revive_Defense/README.md) 包含访问防护、拦截记录及独立控制台。独立代理和控制台的演练范围见[验收记录](Revive_Defense/staging/CHECKLIST.md)。会话、业务数据和密钥不随仓库分发。

## 历史演示与项目目录

[静态预览](Citadel_Workbench/preview/revive.html) 使用固定样本，审批和撤回只影响浏览器中的演示状态。动态工作台的启动与部署方式见上方说明。

| 目录 | 内容 |
| --- | --- |
| [动态工作台](Citadel_Workbench/live/) | 商城、店主后台、规则与模型检查、[部署记录](Citadel_Workbench/deploy/README.md) |
| [访问防护](Revive_Defense/) | 防御程序、测试和本机隔离演练 |
| [历史工作台](Citadel_Workbench/README.md) | 单文件演示、构建工具和静态发布记录 |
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
node --test "Citadel_Workbench/live/*.test.mjs" "Citadel_Workbench/live/*.test.cjs"
.\Revive_Defense\verify.cmd
# 以下命令用于历史静态预览
.\Citadel_Workbench\verify.cmd
~~~

构建脚本会更新工作台的 `preview/`。它会核对旧版输入文件及官网哈希，再同步生成 HTML、脚本白名单配置和校验清单。保留目录结构和原始文件字节。上述验证命令不会部署到服务器。

## 快照范围

- 本次同步包含截至 2026-12-27 的本地项目文件。两个云端目录均以普通文件纳入，原 Git 元数据和提交历史留在本机。历史交接说明反映当时的状态，当前发布版本以工作台的上线记录为准。
- 包含构建所需的非密钥托管清单。真实数据库、登录凭据和证书私钥不属于本仓库。
- `02_Local_Only/` 中的完整合成顾客样本只在本机生成。运行旧版目录测试前，在相应版本的 `03_Source/` 内执行 `node synthetic.cjs`。脚本还会重新生成该版本的 `directory-data.js`。
- 参赛文书、个人图片、第三方参考截图、视频成片与渲染缓存留在本机。历史审片页、配音页和参考图工具如需相应媒体，请在本机补齐素材或按渲染说明生成。工作台独立运行无需这些素材。
- 发布时只选择目标页面和相应的服务器配置。请勿将仓库根目录作为静态站点发布。
