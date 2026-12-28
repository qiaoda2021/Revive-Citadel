# Linux 迁移前的隔离验收

**2026-12-27 更新**　[Linux 独立账号与 HTTPS 演练](linux/README.md) 已在目标机器的临时私有网络通过。它包含下方候选版回归，另有 Nginx、私有套接字、故障、会话、交易、离线核对、运行包启动和回退检查。下方命令只运行基础子集或本机预览。详见[结果](CHECKLIST.md)。

仅供无生产连接的本机副本。所有服务都在 `127.0.0.1` 使用随机端口，测试结束关闭。预检和回退演练不启动浏览器。可另选 Edge 验证本机 TLS。全程不调用生产入口、部署工具或外部模型。

## 并行开发合并候选版

从项目根目录运行。原版和候选版清单独立核对，不能混用。候选版使用 [baseline.json](baseline.json) 加上 [candidate.json](candidate.json) 中人工核对的改动，再验证整份清单和每个文件。遇到不一致会停止。禁止按工作区自动更新摘要。

~~~powershell
$env:Path = "$HOME\revive-tools\node-v24.22.1-win-x64;$env:Path"
$env:NODE_PATH = "$HOME\revive-tools\node_modules"
node Revive_Defense/staging/run.mjs preflight --candidate
node Revive_Defense/staging/run.mjs rehearse --candidate
node --test Revive_Defense/staging/tls.test.cjs
~~~

双击 [preview.cmd](preview.cmd) 可在 Windows 启动本机 HTTPS 预览。使用本机 Edge、Playwright、Node 24.22.1 与 OpenSSL。可将环境变量 `REVIVE_OPENSSL` 设为可信 `openssl.exe` 的本地绝对路径；未指定时依次查找 Git for Windows 默认安装位置和 `PATH` 中的本地盘符目录。浏览器测试和预览单独使用一次性证书。Node 检查证书、主机名与 TLS 连接。临时 Edge 进程仅为本次公钥设置例外，系统信任列表不变。仅供个人设备本机隔离验证，不用于提供公网服务。

交互预览默认使用虚构域名。[TLS 自动验收](tls.test.cjs) 还覆盖固定 IPv4 入口。浏览器将文档示例 IP 作为站点标识，本地测试服务接收连接，直接交给同一进程的 TLS 服务。测试不绑定系统 443 端口，不修改系统代理或 hosts 文件，不向示例地址建立连接。预期结果见[最新验收记录](CHECKLIST.md)。

第一张标签页用于虚构店主的登录和退出，第二张是同源只读安全控制台。普通工作台保留 `/revive`。为避免与原页面冲突，仅在此预览中通过 `/revive?v=console` 和带相同参数的静态文件打开控制台。三个控制台资源由本机 HTTPS 服务直接交付，安全记录来自独立代理，浏览器不替换响应。业务操作不在此预览范围内。不要输入生产信息。正常关闭整个预览浏览器退出。

预览无预填事件。自动化使用隔离测试店铺的一次无效时间范围请求验证拦截。可查看[桌面结果](evidence/local-edge-1440.png)和[窄屏结果](evidence/local-edge-390.png)。图中的数字仅为本地测试结果。

## 并行开发前原始基线复验

使用可信、无预加载脚本的 Node 24，已测 24.22.1。输入是**本轮并行改动前的只读快照根目录**，下面有 `Citadel_Workbench/live` 和 `Revive_Defense`。在隔离 Linux 机上只需要 [清单](baseline.json) 列出的 27 个文件，逐字节保留原相对路径和换行，另带本目录工具。只用本机磁盘和独立测试账号。不要打包整个应用、用户目录、日志、数据库、密钥或配置。

在本目录运行。示例假设快照放在同级的 `baseline`，可替换为本机绝对路径。

~~~sh
node run.mjs preflight ../baseline
node selftest.mjs ../baseline
node run.mjs rehearse ../baseline
~~~

Windows 在项目根目录可使用以下命令。

~~~powershell
$node = "$HOME\revive-tools\node-v24.22.1-win-x64\node.exe"
$base = 'C:\isolated\baseline'
& $node Revive_Defense/staging/run.mjs preflight $base
& $node Revive_Defense/staging/selftest.mjs $base
& $node Revive_Defense/staging/run.mjs rehearse $base
~~~

- `preflight` 只核验运行环境、私有目录、源文件和副本。校验清单及逐文件 SHA-256，拒绝链接、缺件和内容差异。不会执行快照里的程序。
- `selftest.mjs` 用一次性副本测试排除多余文件、防覆盖、拒绝异常输入和失败后清理。需要指定快照路径。
- `rehearse` 重做预检，串行运行原基线的 8 个测试文件，再运行 [切换演练](drill.mjs)。仅复制已校验的字节，子进程使用最小环境。测试参数不接受通配符。历史测试和日志解析只用合成记录。
- 两个 `run.mjs` 模式省略路径时检查工具所在项目根目录。若并行开发已修改文件，应显式指定快照。不要自动刷新摘要或混用版本。更新候选版须独立复核来源、文件范围、接口与预期测试数，再固定新清单和摘要。

Windows 新目录在创建时只授权给当前用户。Linux 需普通非 root 账号，使用 `/tmp` 下随机目录，核验属主和 0700，子进程继承 0077 权限掩码。两端默认清理本次目录。若进程被强杀，先确认测试进程均已退出，再按属主和创建时间核实残留目录，禁止按前缀批量删除。

## 判读

退出码 0 表示**本次命令**的检查通过。非零立即停止，先核对版本、权限与失败序号。演练失败时可看到最近阶段 `baseline`、`compare`、`write`、`offline` 或 `rollback`。工具只打印摘要，避免收集包含测试会话的断言全文。

| 检查 | Windows 预期 | Linux 预期 |
| --- | --- | --- |
| 工具自测 | 3 通过 | 3 通过 |
| 原防护及双进程 | 47 通过，控制套接字 1 跳过 | 48 通过，零跳过 |
| 切换和回退 | 1 通过 | 1 通过，另核对库文件及在场附属文件权限 |

运行通过后仍需逐项核对[实测记录、Linux 差距与回退条件](CHECKLIST.md)。本工具不批准上线。
