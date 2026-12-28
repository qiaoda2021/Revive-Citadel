# 第二家店的本机接入检查

想从添加店铺走到看到第一条拦截记录，请打开[店铺接入中心](center/README.md)。Windows 可双击 [center/start.cmd](center/start.cmd) 先做本机演练。

不是商城？在接入中心选择 **通用网站接入**，可用[静态站或 Node.js 清单](sites/README.md)检查公开文件变动、演练路由权限。此入口不安装服务，也不会改变店铺接入进度。

双击 [check.cmd](check.cmd)，约几秒后可看到本次检查结果。只需 Node 24，已用 24.22.1 验证。无需输入店铺网址、密码或授权信息。

示例中的纸鹤文具店有两位顾客、一位店主、两件在售商品和一件已下架商品。笔记本的当前售价是 25 元，已支付的订单仍是 21 元。[店铺适配示例](stationery.mjs) 从独立的库存、成交和账号记录生成 Revive 所需的结构，不使用原商城程序和数据库。

默认命令在本机启动临时文具店和现有独立代理。两者只监听 127.0.0.1 的随机端口，使用临时配对值和内存事件库，检查结束即关闭。测试模拟受信 HTTPS 前置头。它会验证两名顾客的订单可见范围、店主查看权限、会话失效、错发拦截和故障分类。全部通过表示**示例店铺的读取流程通过本机验证**。

## 用自己构造的样本检查

从项目根目录打开 PowerShell。第一条生成文具店的虚构模板，第二条检查该模板。把模板复制到新文件后，可按自己的店铺结构填入**虚构**记录并重新检查。不要导入原始订单、真实姓名、请求日志、Cookie、密钥或数据库。命令不会主动访问任何输入站点。

~~~powershell
$node = "$HOME\revive-tools\node-v24.22.1-win-x64\node.exe"
$tool = ".\Revive_Defense\onboarding\check.mjs"
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
& $node $tool --sample | Out-File -Encoding utf8 -NoClobber .\paper-sample.json
Get-Content -Raw -Encoding utf8 .\paper-sample.json | & $node $tool --stdin
~~~

如果已将 Node 24 加入 PATH，可以将第一行改为 `$node = "node"`。模板的文件名由 PowerShell 指定。`--stdin` 只读取标准输入的一份 UTF-8 JSON，最大 13 MiB，不启动服务，不解析目标地址。检查时不回显输入内容。末尾加 `--json` 可生成机器可读的结果。

| 模板位置 | 要求 |
| --- | --- |
| `site` | 仅接受 `id`、`origin` 和可选的 `fixedIPv4`。例如 `{"id":"paper-crane","origin":"https://paper-crane.example.test"}` |
| `routes` | 如实填写店铺适配层的 `session` 与 `shop` 路由声明，当前分别匹配 `GET /api/revive/session` 和 `GET /api/revive/shop` |
| `samples` | 每个角色都提供同一身份下的 `session` 和 `shop`。访客 `guest` 必需，顾客 `member` 和店主 `owner` 可暂缺，缺少时显示未验证 |
| `session` | 仅含 `user`、`online`、`setup`、`ai`。访客的 `user` 为 null，登录后仅含正整数 `id`、`name` 和 `role`。身份必须由店铺服务端确定 |
| `shop` | 仅含 `products`、`orders`、`favorites`、`customers` 四个数组。金额使用整数分。顾客订单中的 `uid` 和 `customer` 必须与同一份会话匹配。顾客名单和下架商品仅店主可见 |

[siteProfile](profile.mjs) 校验店铺编号为 2 到 20 位小写英文字母、数字或短横线，首位为字母。站点来源复用 [frontProxy](../standalone/https-origin.mjs) 的规范 HTTPS 校验，无路径、查询或尾斜线。需要固定 IPv4 时显式填写 `{"id":"paper-ip","origin":"https://192.0.2.20","fixedIPv4":"192.0.2.20"}`。示例地址仅用于标识。程序不接受上游地址、独立端口、文件路径或凭据配置。

## 怎样判断结果

| 退出码 | JSON 状态 | 下一步 |
| --- | --- | --- |
| 0 | `compatible` | 给出的样本通过。继续在授权的隔离环境核对真实接口和传输边界 |
| 2 | `partial` | 补齐缺少的角色、在售商品或本人订单正例，再检查 |
| 1 | `incompatible` | 根据“待修正”提示更正后再试。无效命令参数也返回 1 |

以下命令分别运行默认联调、不兼容反例和自动测试。反例故意使用不同的商城路由和他人订单，预期在两处报错并返回 1。

~~~powershell
& $node $tool
& $node $tool --incompatible --json
& $node --test .\Revive_Defense\onboarding\onboarding.test.mjs
~~~

离线模式只比较路由声明和响应样本。它复用 [secureSession](../standalone/https-origin.mjs) 与 [validShop](../egress.mjs)，按紧凑 JSON 估算会话 8 KiB、商城 4 MiB 的上限。真实接口还需要验证 HTTP 状态、响应头、实际字节数、TLS、私有连接、登录 Cookie 与退出流程。顾客收藏只包含商品编号，归属仍要由商店自行验证。没有可信身份时不能启用订单归属判断或店主看板。

本机联调采用临时服务端会话，未接入真实站点或执行交易写入。通过检查不会安装代理、调整路由、切换生产服务或批准发布。示例含故障演练，不能用来承接顾客流量。
