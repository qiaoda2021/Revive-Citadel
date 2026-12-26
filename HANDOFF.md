# Revive × Citadel｜Codex 开发交接

**2026-12-26 上线更新**　经用户授权，公网 `/revive` 已切换为动态版。当前代码在 [Citadel_Workbench/live](Citadel_Workbench/live/)，运行与回退见 [部署记录](Citadel_Workbench/deploy/README.md)。根站及原商城跳转保留。下方为历史快照，静态构建与发布脚本不适用于当前生产工作台。

快照：2026-12-25（原机本地日期）。**新电脑请用 Codex 打开解压后的整个「康莱德」文件夹，勿只打开某个 Git 子仓库。** 先读本文和 AGENTS.md，再打开 Citadel_Workbench/revive.html 与 home.png。优先完成新版 Revive 的回归验收，不要动展示官网，不要自行发布。

## 一、产品、最终目标与当前边界
康莱德竞赛项目，方向 Cyber-Technology and Security。面向没有专职安全人员的店主、小团队和建站工作室。Citadel（坚城）是项目展示品牌，Revive 是实际工作的产品界面，SiteDNA 是业务规则记忆。终点是让站主看懂风险，在隔离副本修复，验证不破坏订单、调价、收藏等关键业务，经授权发布，失败能撤回，并复用已验证的经验。

用户最后一次纠正：**根路径 / 是介绍用的集团官网，保持原样。只优化 /revive 工作台，不要另建 /workbench 站点。** “Citadel_Workbench”只是本地目录名。
- 上次核对的公网入口：https://39.109.58.35/ 和 https://39.109.58.35/revive 。后者当时仍是简易版（e89d4440…），并非本次新版。新版是本地可交互演示，未上线。切换电脑不需要重装服务器。
- 最新工作台 SHA256：1d216c860fc3cbf11ea8e065fa0669e1dda53d393ce10427344f89ead7ca4371。严禁以旧 zip、Git HEAD 或发布文件夹的新旧时间判断当前版本。
- /user、/admin、订单、客户、商品由原托管站 revive-dualguard-v11.plaidhazel4096.chatgpt.site 处理；公网 IP 站是 Nginx 静态页面及固定跳转，不是完整后端。管理员权限由服务端决定，不能靠前端隐藏按钮。工作台模拟事件不等于真实后台日志。

## 二、目录导航
|目录|用途|
|---|---|
|Citadel_Workbench/|**开发主线**。desk.js/css 工作台、model.js 状态机、translate.js 英译、traffic.js/css 流量、build.mjs 合成、model.test.cjs 单测、shot.cjs 本机截图、baseline.cjs 改版前公网对照、revive.html 与 https.conf、SHA256SUMS 成品。|
|Citadel_Deploy_35/simple/|上一版简易检查器，easy.js/css、art.svg、build.mjs、已发布基线及回退说明。**新版直接读取这里的 revive.html 和 https.conf**，不是直接读取 easy.js。|
|Citadel_Deploy_35/bundle/|更早 IP 站首版静态文件；index.html 是保留的官网。上层“部署与回退.md”和 simple/上线记录.md 是旧发布记录，不是新机安装步骤。|
|Citadel_Conrad/|官网原稿、engine.js（工作台复用）、helix/lab/system/main、base.mjs / integrated.mjs、建表 SQL、测试、proof。public/index.html 是官网源构建，和 IP 版链接不同。|
|revive-cloud-publish/|嵌套 Git，main 共 7 个提交，HEAD 39c227282eb76370226fbbc28fdf83db29e48243。旧云站 Worker、Drizzle、迁移与构建；不能仅 clone 这个目录。|
|revive-cloud-v11/|另一个嵌套 Git，main 尚无提交；保留未跟踪的 dist/index.html 与 .openai 配置。|
|Revive_V1 至 Revive_V1_5、Revive_V1_5_Ubuntu/|各阶段离线版、虚构样本、源码、验证与早期安装方案。V1_5/05_Hosting 有后端快照。Ubuntu 旧脚本不要用来覆盖现站。|
|工作台UI参考/、成果/、根目录文件|竞品截图和对照、参赛指南、文书、流程图。压缩包内“外部参考”带用户提供的工具完整方案和 AegisLoop 机制页；方案是产品规划，不是已实现证明。|
|AegisLoop_机制动画、Citadel_Demo、Citadel_Motion|早期演示、视频源程序、27 段分镜、字幕、四人讲稿和最终视频。编辑前读各目录说明。|

根目录本身不是 Git 仓库。保留两个子目录 .git、锁文件、隐藏 .openai/hosting.json（非登录令牌）。未发现项目级 .codex、config.toml 或落盘的 AGENTS.md；迁移包的 AGENTS.md 根据用户在会话给出的规则还原，不包含账户级提示或认证文件。不默认新建 Git 历史。建议新机备份后再决定是否把主线纳入版本控制。

## 三、功能及技术方案
- 原简易版：中英文内容检查（指令、伪授权、联系方式代号替换、纯文本文件）、模拟外发对象和字段检查、临时检查记录；更多工具保留访问范围、访问回放、工单、对照、模拟事件和协作复核。规则有限，不调用真实大模型。旧版管理员登录沿用原站。
- 新班底：侧栏、待处理项、风险列表筛选与搜索、证据抽屉、修复前后、三重验证、批准/异常回滚/手动撤回、SiteDNA 新版本复测、模拟巡检、活动和 TXT/JSON 报告。流量页 24 小时和 6 小时筛选，12,486 次访问与 128 次拦截为**固定样本**。
- 用已有 DNA.run 纯函数和虚构记录校验：不同顾客只能查看自己的订单、已支付金额不随调价改变、收藏按账号隔离。三重验证是规则格式、正常功能、原问题复测的演示，不是已接入实际沙箱。失败不发布；店主批准且健康检查通过才写记忆，异常退回。不得从留言推断授权。
- 原生 HTML/CSS/JS、Canvas、SVG；Node 拼装单文件，不依赖在线 CDN。静态 CSP 对内联脚本用 SHA-256 白名单，禁止外连；HTML 与 Nginx 的白名单必须配套生成。构建严格锁定旧版输入哈希，不要直接改生成页面或取消校验。源码换行、UTF-8 BOM 也可能影响摘要。
- 长期规划：授权范围内最小权限、单一巡检循环、证据分级、先备份后修改、隔离验证、R3 人工批准、可逆发布、观察期及可导出审计。Vue/ECharts、SSH 代理、真实自动巡检与修复、生产环境回滚等在方案中，不是本次交付。禁止将目标指标说成实测、把 IP 当成攻击者身份或把模拟协作说成真实执法。
- 体验要求：中文沟通、非技术人员可直接操作。先讲对顾客的影响、再讲下一步，减少术语和选项，细节可展开。参考 Aikido 的概览、SafeLine 的流量趋势、Corgea 的修复详情、Detectify 的状态筛选，不照搬。保留独特的 SiteDNA、双向检查、记忆保护、可撤回验证。兼顾手机、英文答辩、竞赛视频演示。用户偏好直接可看产物、明确测试和不足、先备份再改。

## 四、安装与运行（Windows，命令均从解压后的根目录起）
原机 Node.js 24.22.1 / npm 11.19.1 / PowerShell 7.7.0 / Git 2.56.0.windows.4；浏览器测试使用 Microsoft Edge + Playwright 1.62.1，参考图预览 sharp 0.35.6。Python 3.12.16 来自原 Codex runtime，原机 python 别名不可用。远端 Ubuntu 24.04.1 + Nginx，历史签发使用 Certbot 5.12.1。新机不依赖旧电脑的绝对路径。
1. 直接双击 Citadel_Workbench/revive.html 可看工作台（登录和站外链接涉及网络）。构建和纯模型测试只需 Node 24。先复制一份解压目录做测试；截图测试会覆盖 proof 或同名 PNG。
2. 安装 Node 24、Git、Edge 后，在 PowerShell 运行：

~~~powershell
node -v
git -C revive-cloud-publish log -1 --oneline
git -C revive-cloud-v11 status -sb
cd Citadel_Workbench
node --test model.test.cjs
node build.mjs
Get-FileHash .\revive.html
Start-Process .\revive.html
cd ..
~~~

3. 浏览器测试依赖可安装在根目录之外，避免修改旧项目清单。原机通过 NODE_PATH 加载；新终端需重新设置：

~~~powershell
$deps = Join-Path $HOME 'revive-tools'
npm install --prefix "$deps" playwright@1.62.1 sharp@0.35.6
$env:NODE_PATH = Join-Path $deps 'node_modules'
cd Citadel_Workbench
node shot.cjs
cd ../Citadel_Conrad
node --test citadel.test.cjs monitor.test.cjs shop.test.cjs
node serve.mjs
~~~

serve.mjs 只服务官网，打开打印的 127.0.0.1 地址，Ctrl+C 停止。工作台需要 localhost 时，在 Citadel_Workbench 将 revive.html 单独复制到空预览目录，使用 Python 3.12 的 python -m http.server 8080 --bind 127.0.0.1 --directory 预览目录，浏览 http://127.0.0.1:8080/revive.html 。不要用项目根目录开静态服务。
4. 需要旧云端构建时在 revive-cloud-publish 下 npm ci、npm run build、npm run validate。Drizzle Kit 0.31.10，ORM 0.45.2；勿对生产库执行初始化。媒体另装 FFmpeg、Pillow、numpy、@napi-rs/canvas 等，按 Citadel_Motion/说明.md 调整原机工具路径、字体和 .libs（如需 skia-python 为 144.1）。本次未重制视频。

## 五、已验证、已知问题和待办
- 迁移时模型 8/8、官网/监控/商城测试合计 15/15 通过。工作台已能在 Edge 打开并切换部分页面，截图在同目录。不是完整线上验收。原测试会重写截图，迁移检查后已用原归档还原 11 张 proof 截图。
- 已知边界：model.js 仅恢复最多 2048 条动作，超限刷新会回到初始状态；过滤或切页时需复核选择、焦点和浏览器返回；desk.js 手机宽度 ≤560px 总览隐藏了导出按钮，可从风险列表导出。新工作台尚未完成全部移动端、英文、审批和回退的浏览器回归。旧 baseline.cjs 检查的是旧公网哈希，不是日常离线测试，发布后会失配。旧 simple/checks.cjs 假设默认页是内容检查，不能直接验收新总览。
- 下一步优先级：① 先补 Playwright 全流程用例。订单模拟异常→自动撤回→重验→批准→刷新→手动撤回；价格选择错误方案应阻止发布；原内容、发送、脱敏、登录、六工具、流量图和报告需复测。② 核对窄屏/长英文、记录上限、报错与重置，避免误认为实时保护。③ 仅在用户确认后更新 /revive，备份现有 HTML 和配置、更新旧 switch.sh 的预期旧哈希并在副本演练回退，验证官网哈希不变、CSP 和 TLS 正常；不得直接运行旧发布脚本。④ 后续在授权的隔离测试环境对接真实后端、权限、审计和健康验证。

## 六、数据和安全迁移
- 本地未找到持久化 SQLite/DB 文件。SQL 和 drizzle 迁移是结构，不是线上数据。测试使用 node:sqlite 内存库。云端 D1 绑定 DB；如继续用同一托管项目，重新授权并核实绑定即可；换服务才通过原平台私密导出、加密传输、隔离库验证、比对行数及角色后切换。不要把数据库转储提交到源码。
- 浏览器 localStorage 的 revive.workspace.simulation.v1 与 citadel_demo_rules_v1 按浏览器和来源隔离，不在压缩包中。可以重建，或先从原页面导出报告作对照，报告不是可直接恢复的备份。内容检查原文及临时记录不迁移。
- 服务器与证书保留在原机远端；新电脑重新登录托管平台、Codex 和云控制台，用新的 SSH 密钥对并核验主机指纹。管理员身份配置 REVIVE_OWNER_EMAIL 只在受控环境重建；不要传私钥、Cookie 或聊天截图。旧会话出现过服务器凭据，应立即轮换。若要迁服务器，TLS 私钥和服务配置要用独立加密渠道或重新签发。
- ZIP 排除 node_modules、.libs、__pycache__、临时渲染试片、线上请求 CSV、known_hosts 等。旧重复压缩包不嵌套，独有版本资料抽取至“历史归档差异”。原始文件保留在旧电脑。参考图、文书、视频归项目内部使用，请勿公开上传整个包。
