# 独立安全代理候选版

该版本把 Revive 放在店铺请求经过的服务器链路上。店主通过同域的 `/revive/security/` 查看防护。关闭浏览器不会停止代理。**目前仅在临时环境验收，未切换线上入口。** [当前生产版运维记录](../deploy/README.md) 仍适用。

```text
浏览器 ── HTTPS ── Nginx ── 私有套接字 ── 安全代理 ── 私有套接字 ── 店铺服务
                      │                     │                       │
              控制台三个静态文件          防御事件库           账号、交易、模型配置
```

## 构建与核验

在可信项目副本中运行以下命令。已验证 Windows 与 Linux 的 Node 24.22.1。Linux 使用非 root 账号。需要系统 tar，离线检查点另需 Python 3 和 SQLite 3.37 或更新版本。

~~~powershell
$artifact = Join-Path $env:TEMP ("revive-runtime-" + [guid]::NewGuid().ToString("N") + ".tgz")
node Revive_Defense/staging/run.mjs preflight --candidate
node Revive_Defense/runtime/pack.mjs $artifact
Get-FileHash -LiteralPath $artifact
~~~

[打包器](pack.mjs) 核对已审阅的 38 项候选清单，限定输出为全新本地路径。运行包只带 12 个运行模块、一个离线核对脚本、三份控制台资源和 `SHA256SUMS`。不会携带商店代码、配置、凭据、数据库或故障测试工具。只有包内控制台的脚本和样式引用改为 `/revive/security/` 下的资源。

先在可信通道核对整包摘要，再解到全新的私有目录并执行 `sha256sum --strict -c SHA256SUMS`。内部清单仅检查文件完整性。运行时代码必须由管理员持有，服务账号只读。不得公开整个解包目录。使用 [Linux 隔离演练](../staging/linux/README.md) 验证装包与回退。包含故障测试的外层验收包只用于临时环境。

## 服务约定

[入口](start.mjs) 通过参数 `store` 和 `agent` 分别启动两个常驻进程。每家店铺需要单独的身份、凭据、状态目录和服务对。正式单元和入口变更需要另行审查。下表中的 `<id>` 取自站点配置。

| 项目 | 店铺服务 | 安全代理 |
| --- | --- | --- |
| 工作目录 | 已核对的原店铺，包含 server.mjs 和 settings.mjs | 只读运行包根目录 |
| STATE_DIRECTORY | 与 REVIVE_DATA 相同，保留当前 store.sqlite | 仅持有交接后的 defense.sqlite |
| RUNTIME_DIRECTORY | `/run/revive-<id>-origin` | `/run/revive-<id>-entry` 和独立的 `/run/<id>-control`，以冒号相连 |
| systemd 凭据 | site、link、原有 32 字节 revive-ai | site、link、front |
| 网络权限 | 通过私有套接字接收请求，保留已授权的模型出口 | 仅 AF_UNIX，不需要互联网 |
| 调用方 | 只允许该店的安全代理连接 | 只允许指定 Nginx 账号连接 |

- `site` 是 [固定站点配置](../onboarding/profile.mjs)，例如 `{"id":"paper","origin":"https://paper.example.test"}`。店铺的 `REVIVE_ORIGIN` 须一致。单地址 HTTPS 使用相同的固定 IPv4 和 `fixedIPv4`。不能用浏览器指定目标地址。
- `link` 与 `front` 分别为独立随机生成的 32 字节密钥，编码为 43 位无填充 base64url。每个角色只从自己的 systemd 凭据目录读取。前置代理覆盖 Host、X-Real-IP、X-Forwarded-Proto、X-Revive-Proxy，清除 X-Forwarded-For 和 X-Revive-Link。只把允许的原工作台和 API 路由送到入口套接字，禁用重试与直连回源。保持官网、证书与现有跳转不变。
- 两个服务使用不同的非特权账号。运行目录由管理员按每次启动的实际 UID 创建，套接字所在目录由监听方持有，属组为调用方专属组，权限 2710。套接字权限 0660，调用方不能替换端点。父目录由系统保护。控制目录 0700，当前单店也支持原有 `/run/revive-defense-control`，控制命令只能在主机本地使用。
- 状态目录 0700，文件 0600，不允许硬链接。对状态目录持有 `flock --no-fork -n -E 73` 排他锁贯穿启动和关闭。该锁仅约束参与协议的程序，旧写入者必须先退出。设置充足的排空时间，演练用 65 秒。代理不可用时禁止绕开防护。
- 两条内部路径 `/_revive/identity`、`/_revive/review` 仅在店铺私有连接配对后使用。前者调用原有会话查询，不额外消耗访客的公开会话额度。后者只允许登录店主主动复核。浏览器请求无法直接选择这两个路径。

## 数据与复核

历史只存脱敏事件。商城交付前检查目前覆盖 `/api/revive/shop`。店铺仍独占账号、订单和模型配置。查询防护记录时本地生成建议。按站点与 6、24 小时时段分别在代理内存保留最多三个汇总样本，选取完整、不重叠且模式相同的样本比较。未读过该时段或重启后可能没有对照数据。

店主明确点击才会请求 AI 复核。服务端重新校验身份、记录版本和模型启用状态。发往 DeepSeek 的店铺数据限时段、拦截总数、分类计数和完整性标记。允许模型从本地给出的选项中选择核查建议，未授权其修改策略。界面不自动调用模型，响应异常时显示本地建议。详见[分析边界与测试](../advisor/README.md)。

## 交接和回退

1. 先核对审批、站点和源文件版本。对照原受保护服务，保留原配置和受控备份。确认店主已初始化、原模型主密钥可用，旧服务无在途交易。仅暂停核准的 Revive 路由，等待旧连接排空。不得回放真实写请求。
2. 两端停止并确认 SQLite 已正常关闭。在两个状态目录上持续持有排他锁，核对无其他写入者和 WAL、SHM、journal 等附属文件。用真实物理路径执行 `python3 -IB runtime/checkpoint.py <业务库绝对路径> <事件库绝对路径>`。不得通过删除附属文件来通过检查。
3. 仅交接当前的 `defense.sqlite`，禁止覆盖目标文件。保留原店铺库及所有者。复核文件摘要、所属账号和权限。复跑检查点，比较 business、history、maxId、events 四个字段。业务摘要覆盖账号、会话、商品、订单、收藏、退货、模型设置、检查结果和规则数据，排除自动巡检会改动的 activity、traffic、runs。核验输出也只在私有环境保存。
4. 交接完成后释放迁移锁，由店铺和代理各自持锁运行。先在受控入口核对页面、会话、权限、历史和错误率。若重启跨越 24 小时保留边界，按同一截止时间对照保留事件、丢失标记和序号，不能仅比较条数。
5. 如有异常，保持路由暂停，等待代理排空再停止店铺。用同样的检查和双锁将**最新事件库**交还原服务，恢复旧配置与原受保护入口。保留已完成的交易。顾客看到 503 时可能已经成交，先核对订单，禁止自动重发。检查点不提供数据库恢复功能。
