# Citadel 竞品官网与 UI 参考

> 依据《Citadel 工具完整方案》的关键词检索整理：站内自愈安全代理 / SSH 接入 / 旁挂防御 / 随机巡检 / AI 隔离修复 / 三重校验 / 原子上线 / 自动回滚 / 面向「没有安全人员」的小团队。
> 检索日期：2026-12-24。全部官网已逐一确认可访问；截图共 35 张，保存在同目录 `screenshots/` 下。

---

## 0. 速览：按 Citadel 的模块对号入座

| 分类 | 产品 | 官网 | 一句话 | 对应 Citadel 模块 |
|---|---|---|---|---|
| **A. 直接同类：AI 发现→修复→验证闭环** | Aikido Security | https://www.aikido.dev | Detect / Fix / Deploy / Verify 四个 agent，「From found to fixed, autonomously」 | 05–08 |
| | AISLE | https://aisle.com | 持续 find → verify → fix，看板四位状态列 | 05–07 |
| | Safeguard (Griffin AI) | https://www.safeguard.sh | 「软件的免疫系统」，自主找 0-day 并修，No ticket, no triage | 05–06 |
| | Corgea | https://corgea.com | AI 自动修 SAST 漏洞；修复未过质量检查会自动重试（self-healing fixes） | 06–07 |
| | CyberArmy AutoFix | https://cyberarmy.ai | 六 agent：Discover→Prioritize→Generate→Apply→Deploy→Rollback，带审批闸门 | 06–08 + R3 审批 |
| | ZeroPath | https://zeropath.com | 验证可利用性 → 生成可合并补丁 → CI 复验 | 05–07 |
| | XBOW | https://xbow.com | 自主渗透；每个 finding 必须带可复现 exploit 才上报 | 05（证据铁律） |
| | Vefixa | https://vefixa.com | 扫网站 → AI 生成 nginx.conf 修复 → 批准后应用 → 复扫验证 | 03 / 06 / 07 |
| **B. 面向无安全人员的小站** | Sucuri | https://sucuri.net | 云 WAF + 恶意清理 + 站点监控，明确面向小企业/建站人/代理 | 03 / 09 |
| | SiteLock | https://www.sitelock.com | 扫描→清除→汇总成一个 Site Health 状态 | 09 报告 |
| | Virusdie | https://virusdie.com | 一个云看板里扫、清、护所有站点，一键操作 | 03 / 09 |
| | Patchstack | https://patchstack.com | WordPress 漏洞情报 + 虚拟补丁（不改代码） | 03 旁挂规则 |
| | GeoTrust Horizon | https://www.geotrust.com/geotrust-horizon-platform | 面向「花不起企业级预算」的中小企业的全合一网站安全平台 | 01 / 09 |
| **C. 旁挂防御 / WAF / 站内探针** | 雷池 SafeLine（社区版） | https://waf-ce.chaitin.cn | 自托管 WAF/反向代理，语义引擎；控制台有攻击统计、地理分布、趋势图 | 03 + 面板 |
| | CrowdSec | https://www.crowdsec.net | 开源；读日志 → 识别恶意行为 → 封 IP；Console 网页端 | 04 / 05 / 03 |
| | 云锁（奇安信） | https://yunsuo.qianxin.com | 服务器端轻量 agent + WAF / RASP 探针 + 内核加固 + 基线检查 | 01 / 03 |
| | 洞态 IAST | https://dongtai.io | 开源 IAST，污点分析，Hover 定位到代码行 | 05 检测 |
| | 安全狗 | https://safedog.cn | 主机安全 + 网站安全 + 防篡改 + 态势感知 | 01 / 03 / 09 |
| **D. 巡检 / 漏扫 / 自动化渗透** | Intruder | https://www.intruder.io | 面向小团队的云漏扫；看板直给 Threat level、Checks、Time to fix | 04 / 05 |
| | Detectify | https://detectify.com | 外部攻击面监控 + 应用扫描；Open / Fixed / Accepted risk / False positive 分栏 | 04 / 05 |
| | Horizon3 NodeZero | https://horizon3.ai | 自主渗透，攻击路径图 + proof of exploit；2026-07 新增 WebApp 自主渗透 | 05 |
| | Darktrace | https://www.darktrace.com | Autonomous Response 自主响应 + AI Analyst 事件摘要 | 09 守护 |
| | Penscan | https://www.penscan.org | 面向成长型企业的自动渗透测试 + 漏洞管理 | 05 |
| **E. 大厂同类信号** | AWS Continuum | https://aws.amazon.com/continuum/ | 自主循环 discover → prioritize → validate → remediate，可逆修复 + guardrails | 整体 |
| | OpenAI Aardvark | https://openai.com/index/introducing-aardvark/ | agentic security researcher：读代码 → 沙箱验证 → 提议补丁 → 人工 review → PR | 05–08 |

---

## A. 直接同类：AI「发现 → 修复 → 验证 → 上线」闭环

### A1. Aikido Security — https://www.aikido.dev

- 官网原话：**detect-agent / fix-agent / deploy-agent / verify-agent**，「From found to fixed, autonomously」，「The only security product that does the work」。
- 定位：面向没有专职 AppSec 团队的工程团队，把 SAST / DAST / SCA / Secrets / 容器 / 云 / AI 扫描收进一个平台。
- 与 Citadel 的对应：detect → fix → deploy → verify 四个 agent 几乎就是「05 发现 → 06 修复 → 07 三重校验 → 08 原子上线」的英文版；「Aikido refined」把 4200 条发现压到 200 条（−96%）对应你们的分诊 / 降噪。
- UI 可借鉴点：
  - 首页四张数字卡：严重度环形图 + **Solved Issues** + **New Issues** + **Auto Ignored（省了多少小时）**；
  - 发现列表直接给 **Fix time** 和状态徽标（Task Open / To Do / PR Open），右侧浮窗展示降噪漏斗；
  - 单条漏洞卡（Minimist CVE 示例）把「TL;DR / Does this affect me? / How do I fix it?」做成三段折叠，右上角一个大大的 **Autofix** 按钮。

![Aikido 漏洞总览看板](screenshots/aikido_dashboard.png)
*Aikido 总览看板：严重度环形图、已解决/新增/自动忽略统计、带 Fix time 与状态的列表、降噪浮窗*

![Aikido 漏洞卡片与 Autofix](screenshots/aikido_autofix_card.png)
*Aikido 单条漏洞卡：风险分环形图 + TL;DR / Does this affect me? / How do I fix it? 三段折叠 + Autofix 按钮*

![Aikido 左侧导航与分类](screenshots/aikido_nav.png)
*Aikido 左侧导航（Feed / Audit / Penetration / Issues / Reports）+ 按 SAST / DAST / SCA / Secret / Malware 过滤*

---

### A2. AISLE — https://aisle.com

- 官网原话：**「continuously finds, verifies, and fixes vulnerabilities in your code」**；宣称 91% true positive rate，多 agent 并行推理。
- 与 Citadel 的对应：它的 **Issues Board** 把漏洞做成四列看板 —— Triaging / In Progress / Needs Action / Awaiting Validation，右边还有 Dismissed / Closed / Ignored，几乎是为你们的「发现 → 修复 → 校验 → 发布」状态机画的原型。
- UI 可借鉴点：
  - 看板卡片上直接显示 **"Fixing… running fixing agent"**、**"Verifying… running verification agent"** 的实时状态条（把三重校验做成可视化进度，而不是只给一个结果）；
  - 每张卡带风险分（7.5 / 9.5）、1st party / 3rd party 标签、OVERDUE 天数；
  - 左侧固定导航：Issues Board / Triaging / Backlog / In Progress / Needs Action / Awaiting Validation / Dismissed / Closed / Ignored + Environment / Repositories / Scanners / Agent Autonomy。

![AISLE Issues Board 看板](screenshots/aisle_issues_board.png)
*AISLE Issues Board：In Progress 列卡片上实时显示「Running verification agent / Running fixing agent」*

![AISLE 流程示意](screenshots/aisle_workflow.png)
*AISLE 工作流示意（Analyzer → Triage → Fix → Fix Verifier → Issue Database）*

---

### A3. Safeguard（Griffin AI）— https://www.safeguard.sh

- 官网原话：**「The immune system for software」**，「finds Zero Days and fixes them autonomously」，「No ticket, no triage」。
- 机制：Griffin AI 用 call-graph + 对抗性反证证明可达性，自己写 patch、跑你的 CI、合并 PR（「runs your CI, merges the PR」）。
- 官网首屏把 SaaS dashboard 直接贴出来：Total Projects / Total Components / Total Vulnerabilities / Total Findings / Critical Findings / High Risk Projects / **Fixes Merged** / Critical Vulnerabilities —— 这个「Fixes Merged」指标很值得你们官网抄。
- 与 Citadel 的对应：06 修复（隔离工作区写 patch）+ 07 校验（跑 CI）+「证据优先」的 reachability 证明。

---

### A4. Corgea — https://corgea.com

- 官网原话：AI 自动修 SAST 漏洞，「self-healing fixes」——自动修复在质量检查失败时会自动重试，增强的 verification 保证低质量补丁不会被应用；覆盖约 85% 漏洞。
- 与 Citadel 的对应：06 修复 + 07 三重校验的英文同款。
- UI 可借鉴点：
  - **Vulnerabilities Workbench**：顶部按 Secrets / SAST / Logic & Auth / SCA Packages / Containers / IaC 分 tab（带计数），按 CWE 分组折叠，列：Path / Severity / Status / **Autofix ready** / Assignee；
  - 点开是一条 **finding drawer**：左侧 Issue explanation + 代码（高危行红色高亮），右侧属性面板（assignee / status / severity / repository / branch / SLA），Suggested Fix 在隔壁 tab；
  - AI Pentesting 总览页：All findings / Auth & AuthZ / Business Logic / Injection / Misconfig SAST 五个分类卡 + 列表。

![Corgea Vulnerabilities Workbench](screenshots/corgea_workbench.png)
*Corgea Workbench：按 CWE 分组 + Severity / Status / Autofix ready / Assignee 列*

![Corgea PR 内建议修复](screenshots/corgea_pr_fix.png)
*Corgea 在 PR 里展示 SQL 注入的修复 diff 与 Change Summary*

![Corgea AI Pentesting 总览](screenshots/corgea_pentest_overview.png)
*Corgea AI Pentesting 总览：按漏洞类别分组计数*

---

### A5. CyberArmy AutoFix — https://cyberarmy.ai

- 官网原话：**「Discover → Prioritize → Generate → Apply → Deploy → Rollback」**，六个专用 AI agent 组成闭环；每次变更都有 **CISO approval gate**；「rollback armed」。
- 与 Citadel 的对应：几乎是「06 修复 → 07 校验 → 08 原子上线（失败自动回滚）」+「R3 人工审批（approvals）」的完整翻版，适合作为官网「竞品对照」里最直接的一家。
- 附加：话术上强调「owns the last mile」「never breaks prod」，你们可以用「可逆」「三重校验」来对标。

---

### A6. ZeroPath — https://zeropath.com

- 官网原话：**「Find and fix exploitable vulns across code, cloud, and runtime」**；先验证可利用性再生成可工作的 patch，「Approve our patches … issue a PR」；CI 重跑扫描确认漏洞消失。
- UI：dark 风 Issues 列表 + 右侧 finding 详情（Description / 代码块 / 底部「Generate Patch」紫色按钮）。
- 与 Citadel 的对应：05 发现（可达性 + 可利用性分诊）+ 06 修复。

![ZeroPath Issues 与漏洞详情](screenshots/zeropath_issue.png)
*ZeroPath：Issues 列表 + 右侧 finding 详情（代码、可利用性、Generate Patch）*

---

### A7. XBOW — https://xbow.com

- 官网原话：**「Only XBOW Can Prove It」**，自主渗透平台；#1 HackerOne（2025-06）、首个登上微软 MSRC 榜单的自主系统、14,000+ zero days；**每个 finding 必须拿出可复现 exploit 才上报**。
- 与 Citadel 的对应：你们 4.6 的「证据铁律」（可复现请求/响应才算 confirmed，高危 ≥2 条独立 proof）就是 XBOW 的「proof」叙事。
- UI：Assessment 页两张大数字卡「8 Open findings（4 Critical / 7 High / 4 Medium / 0 Low / 10 Informational）+ 13 Risk score」，下面是 Findings 表（ID / NAME / PATH / SEVERITY / STATUS / LAST SEEN）。

![XBOW Findings 页面](screenshots/xbow_findings.png)
*XBOW 的 Findings 列表：Open findings 计数 + Risk score + 按严重度标记的表*

---

### A8. Vefixa — https://vefixa.com

- 官网原话：AI 准备好修改 → **展示给你 → 等你明确批准 → 应用 → 重新扫描验证**；示例给的正是 **nginx.conf** 的加固 diff（加 HSTS / X-Content-Type-Options 等 header）。
- 与 Citadel 的对应：方案里「通过 Nginx include 旁挂、nginx -t 后 reload」「修复需授权」「复扫验证」的网站版，客群也是「站点 owner 自己动手」。
- 官网有 LIVE SIGNALS 终端风扫描输出，以及「Scan websites, servers, networks and APIs」的定位，值得看首屏文案。

---

## B. 面向「没有安全人员」的网站安全平台（中小商家 / 建站工作室）

### B1. Sucuri — https://sucuri.net

- 定位：**「24/7 website security … built for small businesses, web professionals and enterprise organizations」**；云 WAF + 恶意软件清理 + 监控；支持多站点/代理（「Multi-site & Custom Plans … for web pros and agencies」）；强调「No complicated setup … set it and forget it」。
- 与 Citadel 的对应：03 防御（云 WAF、虚拟补丁）+ 09 持续守护 + 面向建站工作室的分销。
- UI：站点卡片式，每站三行状态（Monitoring / Firewall / Backup）+ Details 按钮；顶部「All Websites (3/5) / Favorites」+ 状态下拉筛选（Site is Clean / Malware Warnings / Blocklisted / Firewall Disabled / Not Scanned …）。

![Sucuri 站点卡片](screenshots/sucuri_sites.png)
*Sucuri：每个站点一张卡，三行状态 + Details/Add 按钮*

![Sucuri 多站点筛选](screenshots/sucuri_all_websites.png)
*Sucuri All Websites：按站点健康状态筛选*

---

### B2. SiteLock — https://www.sitelock.com

- 定位原话：**「scans websites for malware and known vulnerabilities, removes what it finds, and rolls the results into a single Site Health status」**，**「built for businesses that need their website protected without managing security tools themselves」**；覆盖 patching known CMS vulnerabilities + filtering malicious traffic。
- 与 Citadel 的对应：一句话的「无需自己管安全工具」就是你们目标客户 1（中小商家/小团队）；「Site Health 一个状态 + 排好序的清单」对应你们「不确定先修什么」的痛点。
- UI 可借鉴点：
  - 新版总览：Sites 进度条（Healthy / At Risk / Impaired / Compromised）+ **Needs Attention** 表（Domain / Configuration / Health / Last Scanned / Manage）；
  - 扫描页 4 张卡：SMART Database Scan / SMART File Scan / Vulnerability Scan / Webpage Scan，每张卡有 Status、Last Scan、Issues Found、Scan Now / View Details 按钮 —— 适合做你们的「覆盖矩阵」页面。

![SiteLock 新版概览](screenshots/sitelock_overview.png)
*SiteLock 新版 Dashboard：Sites 健康分布 + Needs Attention 列表*

![SiteLock 站点 Dashboard](screenshots/sitelock_dashboard.png)
*SiteLock 站点 Dashboard：SMART / Domain Verification / Malware Scan 三张卡*

![SiteLock 扫描详情](screenshots/sitelock_scans.png)
*SiteLock Security Scans：4 类扫描卡 + Issues Found*

---

### B3. Virusdie — https://virusdie.com

- 定位原话：**「Scan, clean and protect all of your infected sites automatically … from a single cloud-based dashboard, and with a single click」**；统一 dashboard 管所有站点、所有工具（网站杀毒、防火墙、补丁管理、黑名单监控）。
- 与 Citadel 的对应：09 报告与守护 + 多站点代理视角。
- UI：Websites 列表，每行一张站点卡：Cleaned 4/5、感染/漏洞数、「Fix security issues in one click」按钮、保护分数条（Well protection 4/5）+ 一排能力小图标；顶部分类计数 Infected / Vulnerable / Not synced。

![Virusdie 站点列表](screenshots/virusdie_websites.png)
*Virusdie：站点列表，每站一张卡（状态、保护分数、一键修复）*

![Virusdie 单站详情](screenshots/virusdie_site.png)
*Virusdie 单站详情：网站防火墙、补丁管理、黑名单监控开关*

---

### B4. Patchstack — https://patchstack.com

- 定位原话：**「The leading open source vulnerability database」**；WordPress 生态漏洞情报；付费版提供 **virtual patching（vPatches）**，不改网站代码、不影响性能即可挡住针对特定组件漏洞的攻击。
- 与 Citadel 的对应：03 旁挂防御（不改业务源码的规则拦截）的「虚拟补丁」思路；对建站工作室（大量 WordPress 客户）是直接竞品。
- UI：深色 dashboard —— 左侧 Activity 列表（Vulnerabilities / Improvements / Security Tests），右侧 Threats blocked 折线 + Websites（Total / Vulnerable / Fixed）+ Components 三个环形统计；官网首页 hero 直接铺 dashboard 截图。

![Patchstack 控制台](screenshots/patchstack_dashboard.png)
*Patchstack 控制台：Activity 列表 + Threats blocked 折线 + 站点/组件环形统计*

![Patchstack 官网首页](screenshots/patchstack_home.png)
*Patchstack 官网首屏：一句话定位 + dashboard 截图铺底*

---

### B5. GeoTrust Horizon — https://www.geotrust.com/geotrust-horizon-platform

- 定位原话：**「Protect your sites, servers, and web apps—without any contracts, hassle, or sales calls. Just the security you need, installed in minutes.」**；页面明确写「perfect for you if you're a small/medium business who can't spend like enterprise」。
- 对应：02.2 目标客户与「官网免费一页式就绪报告 + 演示预约」的获客打法；它的 5 步流程（添加资产 → 引导式配置 → 看板看状态 → 逐步修复指引 → 告警通知）可以直接作为你们官网 Onboarding 的参考。

---

## C. 旁挂防御 / WAF / 站内探针

### C1. 雷池 SafeLine — 社区版 https://waf-ce.chaitin.cn ｜ 企业版见长亭官网 https://www.chaitin.cn

- 定位原话：**「自托管的 WAF / 反向代理，保护 Web 应用不受攻击」**，语义分析引擎，宣称低误报；社区版免费、可一键 Docker 部署，控制台默认 9443 端口。
- 与 Citadel 的对应：03 防御部署（Nginx 旁挂规则 + 面板）在国产开源里的最直接参照：左侧导航 Statistics / Applications / Attacks / Allow & Deny / HTTP Flood / Anti-Bot / Auth / Settings；统计页给请求量、拦截量、独立 IP、4xx/5xx 错误率、地理分布地球（3D/2D）、QPS / Requests Status / Blocking Status 折线。
- 社区/行业数据（供参考，非你们实测）：宣称全球部署超 40 万台、日均处理 300 亿次请求、检出率 76.17%、误报率 0.22%。

![SafeLine 控制台统计页](screenshots/safeline_dashboard.png)
*雷池 SafeLine 控制台：指标卡 + 3D 地球 + 国家排行 + QPS / 状态 / 拦截折线*

![SafeLine 控制台（2）](screenshots/safeline_dashboard2.png)
*雷池 SafeLine 控制台另一版：数据概览 + 攻击分布*

![SafeLine 控制台（3）](screenshots/safeline_dashboard3.png)
*雷池 SafeLine 控制台：统计报表*

---

### C2. CrowdSec — https://www.crowdsec.net

- 定位原话：**开源、协作式安全方案**，分析日志、实时识别恶意行为并封禁 IP；Console（app.crowdsec.net）是它的 Web 界面，看告警、封禁决策、态势趋势。
- 与 Citadel 的对应：04 巡检调度 + 05 日志还原攻击 + 03 临时封禁（blocklist）；「读完日志 → 集群情报 → 决定封不封」和你们 R1 的「单 IP 自动封禁、整组可回滚」很像。
- UI 可借鉴点：
  - 深色 dashboard：三张卡 Total Alerts / Active Decisions / Usage Status；Activity History 柱状 + World Map 地图；
  - Top Countries / Top Scenarios / Top AS / Top Targets 四列排行榜 —— 做「攻击来源与类型」页可直接参考；
  - Alerts 页：筛选条 + 事件时间线 + 每行带 scenario、IP、国家、AS、target、remediation 状态；
  - 还有一张「Prevented attacks 596k」的 30 天堆叠柱状图（按攻击类型着色），适合做「持续守护」首页。

![CrowdSec WebUI 仪表盘](screenshots/crowdsec_webui.png)
*CrowdSec WebUI：Total Alerts / Active Decisions + Activity History + World Map + 四列 Top 排行*

![CrowdSec 拦截趋势](screenshots/crowdsec_attacks.png)
*CrowdSec：Prevented attacks 30 天堆叠柱状图 + 每类攻击排行*

![CrowdSec Alerts 页](screenshots/crowdsec_alerts.png)
*CrowdSec Console Alerts：筛选条 + 告警列表*

![CrowdSec Security Engines 看板](screenshots/crowdsec_engines.png)
*CrowdSec Console：各 Security Engine 实例卡片（多站点视角）*

---

### C3. 国内其他可参考的「站内探针」产品

| 产品 | 官网 | 与 Citadel 的关系 |
|---|---|---|
| 云锁（奇安信） | https://yunsuo.qianxin.com | 服务器端轻量 agent；WAF 探针、RASP 探针、内核加固探针；资产管理、微隔离、攻击溯源、基线检查 —— 对应「01 接入采集 + 03 旁挂探针 + 09 基线」 |
| 洞态 IAST | https://dongtai.io | 开源 IAST，基于动态污点分析做漏洞检测，报告直接定位到代码行 —— 对应「05 检测」 |
| 安全狗 | https://safedog.cn | 主机安全 + 网站安全 + 网站防篡改 + 抗 DDoS + 态势感知 —— 小企业客户熟悉的国产同类 |

---

## D. 巡检 / 漏扫 / 自动化渗透（对标 04 巡检 + 05 发现）

### D1. Intruder — https://www.intruder.io

- 定位：云托管 SaaS 漏洞扫描，面向没有专职安全的小团队；宣称覆盖 10,000+ 安全弱点。
- UI 可借鉴点：
  - 左侧红色大块 **Critical Threat Level**，中间列出 Top 3 threats；
  - **Checks available 286,325** 大字，配按严重度的 Checks 分布条；
  - **Average time to fix** 横向柱状（按严重度）+ **Time to fix issues by severity** 面积图（Experience over time）；
  - 右侧 Activity 活动流（新扫描、新威胁、已修复、被忽略、范围变化）。
- 这一点最值得抄：它不优先展示「漏洞列表」，而是先给**一行可读的结论（威胁等级）+ 你该先修什么**。

![Intruder Dashboard](screenshots/intruder_dashboard.png)
*Intruder Dashboard：Critical Threat Level + Top 3 threats + 修复时长统计 + Activity*

![Intruder Dashboard 2](screenshots/intruder_dashboard2.png)
*Intruder Dashboard 另一版：Exposure over time 面积图*

---

### D2. Detectify — https://detectify.com

- 定位：外部攻击面监控（Surface Monitoring）+ Web 应用扫描；瑞典 DAST，靠「白帽 crowdsource」持续供新检测模块。
- UI 可借鉴点：列表 tab 直接写成 **Open(102) / Fixed(398) / Accepted risk(25) / False positive(0)** —— 跟你们 findings.status（confirmed / dismissed）和误报标 dismissed 的字段一一对应；表格列：Title / Scan Source / **CVSS Score 色块** / Asset / severity / status / last scan。

![Detectify Open/Fixed 列表](screenshots/detectify_issues.png)
*Detectify：Open / Fixed / Accepted risk / False positive 四个 tab*

![Detectify 漏洞表](screenshots/detectify_vulns.png)
*Detectify Vulnerabilities 表：CVSS 色块 + severity + 状态列*

---

### D3. Horizon3 NodeZero — https://horizon3.ai

- 定位：自主渗透测试平台（「the world's most experienced AI hacker」），每条攻击路径都有 **proof of exploit**；2026 年 7 月扩展到 WebApp 自主渗透（press release 提到 "vibe-coded applications" 浪潮）。
- UI 可借鉴点：
  - 顶部标签：**IMPACTS / WEAKNESSES / CREDENTIALS / HOSTS / SUBDOMAINS / SERVICES / URLS / CERTIFICATES**；
  - 四张横向柱状图：Attack Paths by Impact Type / Weakness / Credential / Host；
  - 下方表格：Score（10 CRITICAL）/ Name / Type / Weaknesses / Credentials / Hosts / **Time to compromise**；
  - 攻击路径画布（横向时间线 + 节点链）—— 很适合你们「证据链 / 事实图（facts + fact_edges）」的可视化。

![NodeZero 总览](screenshots/nodezero_dashboard.png)
*NodeZero：Impacts 统计 + 四张横向柱状图 + 攻击路径表（含 Time to compromise）*

![NodeZero 攻击路径图](screenshots/nodezero_path.png)
*NodeZero 攻击路径画布：节点 + 时间线 + 证据卡*

![NodeZero 攻击路径图 2](screenshots/nodezero_path2.png)
*NodeZero Attack Path：横向步骤链*

---

### D4. Darktrace — https://www.darktrace.com

- 定位：AI 网络安全，主打 **Autonomous Response（自主响应）** 与 AI Analyst 事件摘要 —— 在攻击早期自动做「最小必要」的阻断动作。
- 与 Citadel 的对应：09 持续守护 + 事件触发应急分支的叙事；它的深色 UI（左侧告警流 + 中间 AI Analyst 摘要 + 右侧网络拓扑）可以作为「值守台」暗色主题参考。

![Darktrace 控制台](screenshots/darktrace_dashboard.png)
*Darktrace 控制台：AI Analyst 事件摘要 + 拓扑图*

![Darktrace 概览](screenshots/darktrace_overview.png)
*Darktrace 概览页*

---

### D5. Penscan — https://www.penscan.org

- 定位：面向成长型企业的自动渗透测试 + 漏洞管理，官网直接展示 `app.penscan.org / dashboard` 的文案样例：24 Open Vulns / 11 Scans / mo / 47 Assets / C+ Risk Score，以及「SQL Injection — /api/login CRIT」「Stored XSS — /comments HIGH」的列表。
- 参考价值：小企业能看懂的 dashboard 文案（Risk Score 用字母等级、资产数、漏洞数）。

---

## E. 大厂同类信号

| 产品 | 官网 | 一句话 | 为什么值得看 |
|---|---|---|---|
| AWS Continuum | https://aws.amazon.com/continuum/ | 「autonomous security service that continuously discovers, prioritizes, validates, and remediates risk … fast, reversible fixes within the guardrails you define」 | 云大厂把「发现→定级→验证→修复」做成自主循环，并且强调「可逆修复 + guardrails（护栏）」，跟你们的「可逆 / 风险闸门」同一套语言 |
| OpenAI Aardvark | https://openai.com/index/introducing-aardvark/ | 「agentic security researcher」：分析仓库→扫描 commit→在隔离沙箱验证可利用→用 Codex 写补丁→人工 review→PR | 你们方案里的「沙箱验证 + 人工确认 + 补丁」在 AI 大厂的产品化版本 |

---

## F. 对 Citadel 官网与 UI 的 6 条可直接借鉴的点

1. **官网首屏 = 一句话 + 产品截图 + 数字卡**
   - 竞品用一句话讲清闭环：Aikido「From found to fixed, autonomously」、Safeguard「The immune system for software」、XBOW「Only XBOW Can Prove It」、Patchstack 首页直接把 dashboard 截图铺底。
   - 你们可用：「从 SSH 接入到原子回滚，一个人的团队也能自愈的站内安全代理」+ 一张值守台大图 + 4 张指标卡（注意：目标指标要标 "targets, not results"，方案 10.2 已写明）。
2. **值守台首页首选 Aikido 的布局**：严重度环形图 + Solved / New / Auto Ignored 数字卡 → 发现列表带 Fix time 与状态徽标。
3. **「攻击态势」页抄雷池 + CrowdSec**：指标卡（Requests / Blocked / 4xx / 5xx）+ 地理分布地球 + QPS / 拦截趋势折线；下面 Top Countries / Top Scenarios / Top Targets 四列。
4. **发现 / 修复详情抄 Corgea + AISLE**：CWE 分组 + Autofix ready 列 + 抽屉式详情（解释 / 代码行 / Suggested Fix diff）；把「三重校验」做成 AISLE 那样的实时进度（Fixing… / Verifying…）。
5. **状态列直接做成 Detectify 的四个 tab**：Open / Fixed / Accepted risk / False positive —— 对应你们 `confirmed` / `dismissed` 与「误报标 dismissed、记录阴性结果」。
6. **审批与回滚抄 CyberArmy**：每个 R3 动作一个「等待人工批准」的闸门卡片 + 回滚就绪（rollback armed）状态；官网「竞品对比」表里可直接列 CyberArmy、Aikido、XBOW、Sucuri、雷池。

---

## G. 官网 URL 清单（可直接复制）

```
https://www.aikido.dev
https://aisle.com
https://www.safeguard.sh
https://corgea.com
https://cyberarmy.ai
https://zeropath.com
https://xbow.com
https://vefixa.com
https://sucuri.net
https://www.sitelock.com
https://virusdie.com
https://patchstack.com
https://www.geotrust.com/geotrust-horizon-platform
https://waf-ce.chaitin.cn
https://www.chaitin.cn
https://www.crowdsec.net
https://yunsuo.qianxin.com
https://dongtai.io
https://safedog.cn
https://www.intruder.io
https://detectify.com
https://horizon3.ai
https://www.darktrace.com
https://www.penscan.org
https://aws.amazon.com/continuum/
https://openai.com/index/introducing-aardvark/
```

---

## H. 截图索引（35 张，`screenshots/`）

| 文件 | 产品 | 页面 | 来源页面 |
|---|---|---|---|
| aikido_dashboard.png | Aikido | 总览看板 | thectoclub.com/tools/best-security-testing-tools/ |
| aikido_autofix_card.png | Aikido | 单条漏洞卡 + Autofix | aikido.dev/use-cases/secure-your-source-code |
| aikido_nav.png | Aikido | 左侧导航/分类 | thectoclub.com/tools/best-penetration-testing-tools/ |
| aisle_issues_board.png | AISLE | Issues Board 看板 | helpnetsecurity.com/2025/10/17/aisle-ai-native-cyber-reasoning-system/ |
| aisle_workflow.png | AISLE | 工作流示意 | news.sohu.com/a/1095014793_115978 |
| corgea_workbench.png | Corgea | Vulnerabilities Workbench | corgea.com/blog/corgea-q3-2026-product-update |
| corgea_pr_fix.png | Corgea | PR 内建议修复 | thectoclub.com/tools/best-cybersecurity-software/ |
| corgea_pentest_overview.png | Corgea | AI Pentesting 总览 | corgea.com/blog/introducing-ai-pentesting |
| zeropath_issue.png | ZeroPath | Issues + 详情 | zeropath.ai |
| xbow_findings.png | XBOW | Findings 列表 | intruder.io/blog/ai-pentesting-tools |
| sucuri_sites.png | Sucuri | 站点卡片 | wp101.com/best-wordpress-security-plugins/ |
| sucuri_all_websites.png | Sucuri | All Websites 筛选 | jumpstreet.org/sucuri-security-review/ |
| sitelock_overview.png | SiteLock | 新版概览 | bluehost.com/help/article/bh-new-sitelock-dashboard-overview |
| sitelock_dashboard.png | SiteLock | 站点 Dashboard | help.one.com/hc/en-us/articles/115005587489 |
| sitelock_scans.png | SiteLock | 扫描详情 | comodosslstore.com/resources/how-to-fix-a-japanese-keyword-hack-in-wordpress/ |
| virusdie_websites.png | Virusdie | 站点列表 | virusdie.com/website-security |
| virusdie_site.png | Virusdie | 单站详情 | virusdie.com/blog/upgrade-148/ |
| patchstack_dashboard.png | Patchstack | 控制台 Activity | bloggingwizard.com/wordpress-security-plugins/ |
| patchstack_home.png | Patchstack | 官网首屏 | galussothemes.com/managewp-alternatives/ |
| safeline_dashboard.png | 雷池 SafeLine | 控制台统计页 | sitepoint.com/safeline-waf-deployment-tutorial/ |
| safeline_dashboard2.png | 雷池 SafeLine | 控制台统计页 | rivers.chaitin.cn/product/co2hvtla60nc73dirk3g |
| safeline_dashboard3.png | 雷池 SafeLine | 控制台统计页 | blog.csdn.net/gitblog_00174/article/details/168871002 |
| crowdsec_webui.png | CrowdSec | WebUI Dashboard | corelab.tech/topics-tags/ |
| crowdsec_attacks.png | CrowdSec | 拦截趋势 | dgerdesmann.de/posts/server-basics/ |
| crowdsec_alerts.png | CrowdSec | Console Alerts | techaddressed.com/tutorials/crowdsec-linux-installation/ |
| crowdsec_engines.png | CrowdSec | Security Engines | docs.crowdsec.net/u/console/security_engines/dashboard/ |
| intruder_dashboard.png | Intruder | Dashboard | comparitech.com/net-admin/free-network-vulnerability-scanners/ |
| intruder_dashboard2.png | Intruder | Dashboard 2 | geekflare.com/network-vulnerability-scanner/ |
| detectify_issues.png | Detectify | Open/Fixed 列表 | cybersecurityinformer.com（esecurityplanet 转载） |
| detectify_vulns.png | Detectify | 漏洞表 | beaglesecurity.com/blog/article/top-snyk-alternatives.html |
| nodezero_dashboard.png | NodeZero | 总览 | horizon3.ai/nodezero/ |
| nodezero_path.png | NodeZero | 攻击路径图 | netfos.com.tw/Projects/netfos/pages/product/NodeZero.html |
| nodezero_path2.png | NodeZero | Attack Path | horizon3.ai/intelligence/blogs/nodezero-updated-with-attack-content-for-critical-confluence-rce/ |
| darktrace_dashboard.png | Darktrace | 控制台 | akto.io/blog/ai-security-vendors |
| darktrace_overview.png | Darktrace | 概览 | heimdalsecurity.com/blog/arctic-wolf-competitors/ |