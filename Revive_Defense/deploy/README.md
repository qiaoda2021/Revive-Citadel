# Revive 服务器防御记录

## 2026-12-26 实时拦截面板

北京时间 15:44:18 上线[访问防护](https://39.109.58.35/revive#traffic)。本次变更只涉及工作台的 `app.js`、`app.css` 和防御目录的 `online.mjs`、`defend.mjs`、`policy.mjs`、`history.mjs`。后续发布请保留这六个文件的当前改动。保留原登录、AI 设置、业务数据、Nginx 和官网。防御历史由服务用户单独写入 `/var/lib/revive/defense.sqlite`，权限 0600。重启后仍可查询保留期内的事件，终端控制计数仍按进程重新计算。

首次切换在连接空闲、策略为标准防护时执行，停服至健康检查完成用时 680 毫秒。[一次性导入](../import-history.mjs) 只接受原服务日志中有来源标记且符合事件规范的拦截。切换时 350 条，15:44:43 复核累计 363 条，新增 13 条与进程计数相符，日志合计也为 363 条。不要向正在写入的库重复导入。

Windows 73 项通过，1 项 Linux 专项跳过。服务器私有网络隔离测试 70 项通过。另用一次性内存店主和脱敏日志副本验证接口总数与最新 100 条。公网验证匿名访问返回 401 且禁止缓存，未登录店主账户。官网、重定向、静态文件、访问权限和服务状态均已核对。

本次发布目录为 `/root/revive-live-audit-1226-1534`，归档 `launch.tar.gz` 的 SHA-256 为 `2867ed4066ddff606ffac53688d7420114559e3eee10c0e9a8373e39f3746bdd`。五个原文件存于 `previous/`。本次回退指令为 `bash /root/revive-live-audit-1226-1534/switch-feed.sh rollback`，校验后只恢复本次替换的文件并重启 Revive，保留独立历史库。后续版本如有变化须先合并核对。本次未在生产执行回退。

## 首次防御部署记录（历史版本）

北京时间 2026-12-26 15:11:44，[线上工作台](https://39.109.58.35/revive) 启用标准防御。日志监控单独运行。业务接口继续由原动态服务提供。生产库未用于试验，未创建测试账号、订单或店主。商城的正常启动巡检与访问统计照常记录。

## 给动态工作台开发者

开发仍使用 `Citadel_Workbench/live` 原有命令。本次只在项目的 `Revive_Defense` 目录写入。服务器的 `revive.service` 由 [90-revive-defense.conf](90-revive-defense.conf) 增加私有运行目录和启动入口，未修改原服务文件、应用源文件、官网或 Nginx 配置。切换前确认连接空闲，仅重启了 Revive。原业务数据库文件保持不变，复用原有会话和店主初始化机制。

- systemd 加载 `/etc/systemd/system/revive.service.d/90-revive-defense.conf`，调用 `/opt/revive/node /opt/revive-defense/online.mjs`。该入口从原工作目录 `/opt/revive/app` 导入已有 `workspace()`，保留数据目录、HTTPS 来源、模型选项和回环端口 4317。防御与应用在同一进程内，没有第二份商城或额外公网管理端口。
- 后续发布请保留回环监听、Nginx 覆盖的 Host、X-Real-IP 和 X-Forwarded-Proto。服务仍会装载上述启动配置。如果新增 URL、参数或商城响应字段，请同步核对 [入口清单](../defend.mjs) 和 [出站规则](../egress.mjs)。变更工作目录、端口、站点、数据库位置、启动参数或 `workspace()` 接口时也需同步复验启动入口，避免拦截新功能或启动失败。
- 出站检查仅覆盖商城 `GET/HEAD /api/revive/shop`，单次 JSON 上限 4 MiB。店主可查看退货检查结果，顾客只能看到自己的订单。其他接口依靠原有账号与业务权限。限流按来源及操作组执行，可能影响共用出口的用户。首次部署的阈值需结合实际流量观察。
- [日志服务](revive-defense.service) 单独开机启动。使用受限动态用户、私有网络和独立的 Node 24.24.0，按文件名跟随现有 Nginx 站点日志。日志范围包括首页及工作台，无法从已有四列格式区分请求路径或来源。指标进入本机系统日志，未配置外部通知。防御模块拦截的请求可能不会出现在应用自身的业务统计中。

## 验收与查询

服务端隔离环境使用原版 Node 24.22.1 和实际应用模块运行 34 项测试，全部通过。试运行使用私有网络和内存库，禁止读取生产数据目录。验证了策略演练、加严与撤回。公网 Edge 在 360 和 1440 像素下通过官网、工作台资源、重定向、登录与注册入口检查。访客查询没有返回顾客、收藏或订单。首次观察结束时防御进程完成 24 次请求，服务器错误和异常重启均为 0。详见 [验证记录](verification.log) 和 [发布基线](expected.sha256)。

服务器管理员可在本机执行以下只读检查。

~~~sh
systemctl is-active revive revive-defense nginx citadel-35-renew.timer
/opt/revive/node /opt/revive-defense/control.mjs status
/opt/revive/node /opt/revive-defense/control.mjs audit
journalctl -u revive-defense -n 12 --no-pager -o cat
~~~

策略控制使用 `/run/revive-defense-control/policy.sock`，父目录和套接字均为 0700。只有服务身份及系统管理员可访问。终端参数 `test` 生成有效 60 秒的演练提案，`approve <批准号>` 临时加严 10 分钟，`undo <当前版本号>` 可提前撤回。前 60 秒内同版本连续发生 3 次应用 5xx 且其间没有成功响应时恢复标准策略。到期检查在下一次请求或状态读取时执行。重启清空内存中的事件和计数，恢复标准防御。本次生产环境没有启用临时加严。

## 首次部署回退（仅适用于原始基线）

本次服务器发布目录是 `/root/revive-defense-1226-1159/`。原启动单元副本在 `before/revive.service`，未复制业务数据库、登录凭据或初始化码。回退仅撤销本次防御启动配置并重启动态服务。独立日志监控继续运行。切换脚本会先校验完整性和当前版本，若后续发布导致基线变化，先核对新版本，避免覆盖其他人的工作。

~~~sh
cd /root/revive-defense-1226-1159
sha256sum -c release/expected.sha256
bash release/switch.sh rollback
~~~

单独停止监控可由管理员执行 `systemctl disable --now revive-defense.service`，不会停用业务服务。生产环境本次未执行回退。各发行包均通过 SHA-256 校验。

| 文件 | SHA-256 |
| --- | --- |
| Node 24.24.0 Linux x64 tar.xz | `e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17` |
| monitor1.tar.gz | `f41769db885d5717f56c3cc2744672ca210ddba8103f5801aa4a2fd2c61454a2` |
| gateway1.tar.gz | `6734d65fc30a9ebe6352a03587acdc5ee43d92dd0aa9dc745d249798237ef2b1` |
| probe1.tar.gz | `1215650a2fef350304a44a53aa83483a7cd11fa05999dc5e0a52df2265e026c0` |
| release.tar.gz | `3a7c07295e653776057c2f84a728b16aacebf9a6511455bca1fc571f5a4a8789` |
