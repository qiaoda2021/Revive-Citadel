# Ubuntu 自有店铺接入

供有服务器管理权限的操作人员使用。仅支持与本次运行包配套的 Revive 动态店铺。安装器不下载软件、不创建账号、不迁移数据库、不更换模型密钥，也不改动现有 Nginx 或旧服务。准备阶段完成后需要店主批准才可启动。

## 准备表

`<id>` 代表本店站点编号，请与接入中心核对。编号由 `rv-` 和 12 位小写十六进制字符组成。全程使用一套站点专属目录、账号和原始数据，所有路径须为真实物理路径。先在隔离环境复验并保存旧入口、服务配置和可恢复备份。

| 检查对象 | 现有条件 |
| --- | --- |
| 系统 | Ubuntu 24.04、systemd 255 或更高、可信的 `/opt/revive/node` 24.x、Nginx、Python 3 和 SQLite 3.37 以上、util-linux 的 flock |
| 身份 | 本机已有 `<id>-store`、`<id>-agent`、`www-data`，各有独立同名主组，禁用交互登录，无额外组成员。Nginx 工作进程专用 www-data |
| 店铺 | `/opt/revive-shops/<id>` 内含原版本的 server、settings、auth、checks、guard、shop 六个 .mjs 文件及 index.html、app.js、app.css。安装器逐项核验摘要。root 持有，目录链建议 0755，九个代码文件建议 0644。仅给服务组遍历或读取权限会被拒绝。密钥与数据库须留在各自的私有目录 |
| 业务库 | `/var/lib/revive-<id>-store/store.sqlite`，店铺账号持有，已有唯一店主及模型配置行 |
| 事件库 | `/var/lib/revive-<id>-agent/defense.sqlite`，代理账号持有。两个状态目录各为 0700，数据库各为 0600，禁止链接、共享与未完成初始化 |
| 原密钥 | `/etc/revive-shops/<id>/revive-ai`，原店铺使用的 32 字节主密钥，root:root 持有，权限 0600。安装器只核对属性，管理员还需核对密钥来源与可用性 |
| 网站 | 本机 Nginx 上单独的 HTTPS 虚拟主机，域名与安装包绑定一致，不含端口。证书须受信任且可从本机 127.0.0.1:443 验证 |

如果原入口只有固定 IP、服务使用动态账号或两库共用一个目录，请先在隔离环境完成域名、服务账号和分库交接。切换域名后原登录状态不会随域名迁移。新站点控制套接字位于 `/run/<id>-control/policy.sock`，原有固定路径的控制命令不会自动切换到这里。

**先完成离线交接。** 暂停这家店铺的 Revive 路由并排空写入，停止旧写入者，核对两个库已经正常关闭并分开存放。发现 WAL、SHM 或 journal 附属文件时先按原数据库流程处理，不得手工删除。目录锁只能协调遵守同一协议的程序。禁止让新旧服务同时写同一个库。

## 检查与准备安装

1. 通过可信通道核对安装包整体 SHA-256 与来源。使用 root 私有的新目录，例如 `/root/revive-kit-<id>`，权限 0700。以 `umask 077` 和 tar 的 `--no-same-owner --no-same-permissions` 解包。上级目录须由 root 持有且不允许其他人写入。不要解到网站根目录或公共临时目录。保留安装包以便复验和回退。
2. 在包含 `connect.mjs` 的目录执行下列命令。请通过受控的管理员终端操作，避免把绑定文件、站点凭据和命令输出传给第三方。

```sh
sudo /opt/revive/node connect.mjs inspect
sudo /opt/revive/node connect.mjs install
```

离线检查持有两个目录锁，核对数据库结构、完整性、店主与配置行。准备安装仅在 `/opt/revive-sites/<id>` 创建运行文件、控制台资源、新配对凭据、单元模板和待审查的 Nginx 片段。已有同版本安装会重新验证，不重新生成凭据。把本次生成的 `receipt.json` 或带编号的收据导回接入中心。收据遗失时可用原包重跑 install。目录残缺、文件变动或版本不符时会中止，请先核查来源并保留现状。

## 店主批准后启用

将接入中心签发且仍有效的 `approval.json` 放入原包目录，由 root 独占。在维护窗口内确认旧写入者仍已停止，再执行一次。

```sh
sudo /opt/revive/node connect.mjs activate
```

命令仅新建 `/etc/systemd/system/revive-<id>-store.service` 和 `revive-<id>-agent.service`，先启动店铺，再启动代理。通过私有套接字探测访客会话后，为这两个单元登记开机启动。运行时会执行店铺原有巡检及历史保留策略。模型使用原店铺已保存的配置，未继承命令行或旧进程中的模型环境变量。启动失败会尝试撤销本次注册，请核对两个单元的实际状态，再决定是否恢复旧服务。

**只有管理员手工切换入口后才会接流。** 在对应域名的 HTTPS `server` 块中，仅替换旧 Revive 工作台与 API 路由，保留官网、证书和其他跳转。先审阅生成的片段，确认没有重叠的精确或优先路由，按原站要求保留安全响应头。只引用本站文件。

```nginx
include /opt/revive-sites/<id>/nginx.conf;
```

Nginx 主进程需能读取 root 私有配置。不要公开 `nginx -T` 输出，其中可能包含前置凭据。执行 `sudo nginx -t`，仅在检查通过后执行 `sudo systemctl reload nginx`。核对 `/revive`、`/revive/security/`、顾客权限和正常访问。继续执行下列命令。

```sh
sudo /opt/revive/node connect.mjs verify
```

verify 要求两个单元运行且已登记开机启动，复验本机私有套接字，并通过本机 TLS 检查站点标记、访客会话与防护标记。把本次 `active.json` 或带编号的收据导回接入中心。该检查无法证明外部 DNS、其他入口或公网链路的可用性。

## 安全撤销与手动恢复

1. 先暂停新入口的 Revive 路由，排空在途交易。出现超时或 503 时先核对订单状态，禁止自动补发。不要先将流量送往未核验的旧服务。
2. 进入原安装包目录，运行 `sudo /opt/revive/node connect.mjs rollback`。命令只处理模板与本站版本、凭据标记一致的单元，先停代理再停店铺，解除两项开机启动和系统单元注册。安装目录、凭据、站点配置、业务库和最新事件库均保留。撤销不会自动改动 Nginx。
3. 若操作中断、单元来源异常或状态不明，保持路由暂停。用 `systemctl show` 按完整单元名核对 FragmentPath、DropInPaths、ActiveState 和 MainPID。未经核实不要删除目录、替换单元或批量停止进程。核实无旧进程、无其他写入者后再进行数据交接。
4. 手动恢复旧受保护服务时，按原交接记录锁定两个状态目录并核对最新检查点。若旧服务要求合并存放，按原迁移流程交还最新事件库并复核摘要、归属和权限，保留所有已完成交易。恢复原站点配置，测试通过后平滑重载 Nginx。若后续决定再次启用本次版本，重新检查前置条件并取得有效批准。

## 本机开发验证

在项目根目录运行 `node --test Revive_Defense/onboarding/center/linux/install.test.mjs`。测试使用独立临时目录、虚构账号和模拟 systemd，覆盖权限、重复安装、故障清理和回退。Linux 还会离线检查单元语法、辅助程序语法及临时目录锁。实际系统单元、账号、重启与 Nginx 接流须在独立 Ubuntu 环境另行验收。
