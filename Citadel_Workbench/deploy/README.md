# Revive 公网发布记录

## DeepSeek 更新 · 2026-12-26

店主登录[系统设置](https://39.109.58.35/revive#settings)后可选择 deepseek-flash 或 deepseek-v4-pro。只允许调用官方 HTTPS 接口。测试连接会提交一条固定的营业时间询问，可能产生模型费用，不会保存草稿。保存配置不触发请求。实际复核仅在内容检查、发送前检查中逐次勾选后使用。自动巡检与退货检查继续使用内置规则。初次上线未配置真实 API 密钥。

生产服务通过 systemd LoadCredential 从 /etc/revive/ai.master 读取独立的加密主密钥。SQLite 只保存 API 密钥的 AES-256-GCM 密文和模型设置。主密钥需与数据库分开保管及备份，恢复时需要匹配的主密钥。密钥不回显，已保存时留空沿用。删除配置会恢复部署环境提供的模型（仅当另有配置）。如需彻底撤销访问，请同时在 DeepSeek 平台撤销旧密钥。

本次更新包为 deepseek.tar.gz，服务器目录 /root/revive-ai-1226。保留 Revive_Defense 的启动入口与监控服务，给防护层登记了 ai-settings 的 GET、HEAD 和 POST 方法。上线前服务器通过 61 项隔离测试及凭据读写验证。发布后已校验工作台文件、首页、原站跳转和未登录配置接口。真实密钥认证及推理需由店主点击测试连接确认。

更新前的代码、服务定义及 SQLite 在线快照在该目录的 previous 子目录。当前版本可在该目录执行 `sha256sum -c current.sha256` 核对文件。只有全部匹配且确定需要撤销本次更新时，才执行 `bash Citadel_Workbench/deploy/ai-rollback.sh`。此操作会重启服务并撤销 DeepSeek 配置界面，保留业务数据、已有防护及加密主密钥。下方首次发布的回退步骤针对恢复旧静态页面。

## 首次动态发布

2026-12-26 已将 [工作台](https://39.109.58.35/revive) 切换到 Node.js 24.22.1 与 SQLite。源码在 ../live。首页和原有 /user、/admin 等六处 302 跳转保持原样。线上是独立新库，未导入 Windows、本机测试或旧商城数据，不接收付款、执行退款或安排发货。

## 首次使用

- 在未登录的窗口打开[设置店主](https://39.109.58.35/revive#setup)，输入本机用户私有目录 %USERPROFILE%\.revive-private\owner-setup.txt 中的一次性码，使用独立用户名和 12–128 位密码。店主账号只能设置一次，完成后删除本机码文件。无自助密码重置。
- 服务端首次启动在 /var/lib/revive/setup.key 生成初始化码。初始化前重启保持有效，成功后自动删除。不要把码写进项目、网址、截图、日志或聊天。
- [顾客注册](https://39.109.58.35/revive#register) 已开放，无需邀请码。店主先在商品管理上架商品，顾客即可收藏和下单。店主、顾客请使用不同浏览器配置。店主巡检与审批流程见 [使用说明](../live/README.md)。

## 服务与验证

Nginx 配置 /etc/nginx/conf.d/citadel-35.conf 仅代理工作台、两项静态资源和 /api/revive/。保留 HTTP 转 HTTPS、ACME、原站 CSP。systemd 单元 revive.service 以动态用户在 127.0.0.1:4317 运行，代码位于 /opt/revive/app 实体目录。数据库 /var/lib/revive/store.sqlite 使用 WAL。业务备份请用 SQLite 在线备份或停服后一并保留数据库、WAL 和相关文件，存于私有加密位置。此次发布的静态备份不含新增业务数据，未配置异机定时备份。

本机通过 25 项测试，服务器通过 24 项独立库测试。发布前在旧配置下演练恢复并核对重启后初始化码。公网核验包含首页哈希、三种工作台 URL、脚本和样式、跳转、HTTPS 接口、鉴权及 360 / 1440 像素 Edge 页面。未在生产库创建测试账户和订单。Windows 在设置好 ../live/README.md 中的 Node 与 NODE_PATH 后可运行 node verify.cjs 复验。

## 回退

服务器发布目录 /root/revive-live-1226，backup 子目录保留静态三件套。stage.sh 仅用于本次首次安装。不要重复运行。回退会暂时中断动态业务、恢复静态入口并停用服务，保留数据库。脚本会核对当前配置以防覆盖后续改动。

```sh
cd /root/revive-live-1226
bash deploy/rollback.sh
```

在原版本文件未改动的情况下重新启用动态版可运行以下命令。切换检查失败会触发回退。

```sh
cd /root/revive-live-1226
systemctl start revive
systemctl is-active revive
bash deploy/publish.sh
```
