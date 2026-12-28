# Ubuntu 自有店铺接入

供已获授权的服务器管理员使用。`<id>` 代表本店站点编号，请与接入中心核对。编号由 `rv-` 和 12 位小写十六进制字符组成。下载的本店清单已填好编号。直接阅读包内说明时，请先替换所有占位符再执行命令。

**先选一条路线。** 店主在接入中心第 3 步导入的收据决定后续批准范围。

| 路线 | 第 3 步交给店主 | 店主批准后 | 撤回 |
| --- | --- | --- | --- |
| 由安装器切换本站入口 | 停店前运行 `doctor`，交回 `ready.json` | 管理员手工预置维护入口，排空旧服务，再用 `deploy` 安装、启动、切流并验收 | `withdraw` 先验证维护入口，再停用双服务 |
| 管理员手动切流 | 在维护期运行 `inspect` 和 `install`，交回 `receipt.json` | 运行 `activate`，管理员手动切流，再用 `verify` 验收 | 管理员先暂停入口，再运行 `rollback` |

两条路线均需核对店铺域名、时钟、维护窗口和回退负责人。先在隔离环境演练。请备份原站点配置、服务定义和两库，分开保管原主密钥，确认能恢复。安装器不会下载软件、创建账号、迁移数据库或代停旧服务。

## 准备表

| 检查对象 | 现有条件 |
| --- | --- |
| 系统 | Ubuntu 24.04、systemd 255 或更高、可信的 `/opt/revive/node` 24.x、Nginx、Python 3、SQLite 3.37 或更高、util-linux 的 flock |
| 账号 | 本机已有 `<id>-store`、`<id>-agent`、`www-data`，各有独立同名主组，禁止交互登录，不加入其他组，主组无其他成员。Nginx 工作进程专用 www-data |
| 配套店铺 | `/opt/revive-shops/<id>` 含 server、settings、auth、checks、guard、shop 六个 .mjs 文件及 index.html、app.js、app.css。安装器核验摘要。root 持有，目录链建议 0755，九个文件建议 0644。仅允许服务组读取会被拒绝 |
| 业务库 | `/var/lib/revive-<id>-store/store.sqlite`，店铺账号持有，已有唯一店主和模型配置行 |
| 事件库 | `/var/lib/revive-<id>-agent/defense.sqlite`，代理账号持有。两库各由对应账号独占，目录 0700，文件 0600，禁止链接或共享 |
| 原主密钥 | `/etc/revive-shops/<id>/revive-ai`，32 字节，root:root 持有，0600。管理员另行核对密钥来源及可用性，切勿重新生成替代原件 |
| 网站 | 本机 Nginx 独立 HTTPS 虚拟主机，域名与安装包一致，不含端口。证书须受信任，可从本机 127.0.0.1:443 按本站域名验证 |

所有目录都使用真实物理路径。如果原站只有固定 IP、使用动态账号或两库共用目录，请先安排独立的域名、账号与离线分库交接。切换域名后需重新登录。不要把密钥、数据库、绑定文件、安装包或收据放进网站目录或公共临时目录。

## 1　核对并解包

使用已有受控管理员会话。以下示例假定管理员已通过可信渠道将本店安装包存入 `/root`，由 root 独占。先单独执行摘要检查，与接入中心显示的完整 SHA-256 比对。

~~~sh
sudo sha256sum /root/revive-<id>.tgz
~~~

摘要及来源一致才执行以下步骤。使用固定目录 `/root/revive-kit-<id>`，root:root 持有、0700。目录已存在时命令会停止，请核对原包，禁止覆盖解包。保留本次目录及收据，后续复验和撤回仍会用到。

~~~bash
sudo /bin/bash -eu <<'BASH'
umask 077
kit=/root/revive-kit-<id>
mkdir -m 0700 -- "$kit"
tar --no-same-owner --no-same-permissions -xzf /root/revive-<id>.tgz -C "$kit"
BASH
~~~

下文和页面使用同一套完整路径。需要远程回传时，请先读第 6 节，**同一操作只执行一次**。

## 2　停店前预检与店主批准

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs doctor
~~~

`doctor` 对店铺做只读检查，核对系统工具、当前 Nginx 配置、专用账号、配套代码、原密钥属性、双库路径和权限以及运行包。它不打开业务库、不启停服务、不改路由。通过后只在安装目录生成 `ready.json`。写入锁、数据库完整性和服务状态将在安装时复查。

把本次预检收据交给店主。店主核对结果、通过隔离业务规则验证并明确批准**安装和切流**后，将本站 `approval.json` 通过受控渠道交给管理员。管理员核对批次与有效期，将它作为 root 独占的普通文件放在 `connect.mjs` 同目录，权限 0600。批准与收据各有效 24 小时。手动启动批准不能用于 `deploy`。选择手动路线时，按第 5 节操作，向接入中心提交安装收据。

## 3　预置维护入口并启用

### 只在首次接入时手工预置

先确认备份有效，禁止其他管理员或自动化同时改动或重载 Nginx。预留 `/etc/nginx/revive-sites/<id>.conf`，文件必须是 root:root、0600、单一链接的普通文件。目录链须由 root:root 持有，组及其他用户不可写，禁止符号链接。以下命令在同一目录生成临时文件，已有目标只允许逐字节核对，内容不同会停止，**不会覆盖原文件**。

~~~bash
sudo /bin/bash -eu <<'BASH'
umask 077
kit=/root/revive-kit-<id>
dir=/etc/nginx/revive-sites
route="$dir/<id>.conf"
for path in / /opt /opt/revive /etc /etc/nginx /root "$kit"; do
  [[ -d "$path" && ! -L "$path" && $(stat -c '%u:%g' "$path") == 0:0 ]]
  (( (8#$(stat -c %a "$path") & 022) == 0 ))
done
exec 7<"$kit"
flock -n 7
exec 8</opt/revive
flock -n 8
exec 9</opt
flock -n 9
if [[ ! -e "$dir" && ! -L "$dir" ]]; then mkdir -m 0700 -- "$dir"; fi
[[ -d "$dir" && ! -L "$dir" && $(stat -c '%u:%g' "$dir") == 0:0 ]]
(( (8#$(stat -c %a "$dir") & 022) == 0 ))
tmp=$(mktemp "$dir/.maintenance.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
/opt/revive/node "$kit/connect.mjs" maintenance > "$tmp"
test -s "$tmp"
if [[ -e "$route" || -L "$route" ]]; then
  [[ -f "$route" && ! -L "$route" && $(stat -c '%u:%g:%a:%h' "$route") == 0:0:600:1 ]]
  cmp -s -- "$tmp" "$route"
else
  ln -T -- "$tmp" "$route"
fi
BASH
~~~

命令失败先查原因。文件若已指向本站运行片段，请先确认是否正在接流，禁止强制改成维护。上面的预置命令按安装器顺序对解包目录、`/opt/revive` 和 `/opt` 获取非阻塞目录锁。锁冲突时等当前操作结束后核对状态，不删目录、不强行解锁。

### 在维护窗口暂停本站路由

在对应域名的 HTTPS `server` 块中，**仅替换旧 Revive 工作台、控制台和 API 路由**，手工加入下面这一行。禁止通配 include。保留官网根路径、证书、其他跳转与安全响应头，检查没有重叠的精确或优先路由。Nginx 主进程须能读取 root 私有配置。

~~~nginx
include /etc/nginx/revive-sites/<id>.conf;
~~~

~~~sh
sudo /usr/sbin/nginx -t && sudo /usr/bin/systemctl reload nginx
~~~

核对官网和其他路由仍正常。本机以本站域名经受信 TLS 访问 `/api/revive/session`，应返回 503、`X-Revive-Maintenance` 值 `<id>` 和 `Cache-Control` 值 `no-store`，不带活动站点或防护标记。检查 `/revive` 和 `/revive/security/` 同样进入维护。不要公开 `nginx -T` 输出，其中可能包含凭据。

**离线交接**　排空在途请求，停止旧写入服务、后台任务和自动拉起机制。确认无其他写入者，两库已正常关闭并分开存放，保存最终检查点和可恢复备份。遇到 WAL、SHM 或 journal 附属文件时按原数据库流程处理，禁止手工删除。两个状态目录上的锁只约束使用相同锁协议的程序。不得同时运行新旧写入者。

### 一条命令安装并切流

核对域名、站点编号、批准和维护状态后执行。

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs deploy --confirm-<id>
~~~

安装器在 `/opt/revive-sites/<id>` 准备运行文件、控制台、配对凭据和服务模板。首次启动或撤回后重新启动前，先检查 Nginx 配置并通过本机 TLS 分别确认会话接口、工作台和控制台处于本站维护状态。检查失败不会注册服务。通过后先启动店铺再启动代理，私有套接字验收通过后登记两项开机启动。店铺继续执行原有巡检与历史保留策略，使用原来保存的模型配置。

安装器确认维护入口生效后，仅将本店预留文件切换为引用 `/opt/revive-sites/<id>/nginx.conf`，替换前后分别检查配置，再平滑重载。它通过本机 HTTPS 核对证书、站点编号、防护标记和访客会话，通过后保存 `active.json`。交回启用收据，再从外部核对实际域名、首页、工作台登录、顾客权限和 `/revive/security/`。收据不能证明外部 DNS 或公网上所有入口都已切换。

## 4　撤回本站接流

先安排维护，暂停新增写入，排空交易并保存当前检查点。确认目标是这家店，执行以下命令。

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs withdraw --confirm-<id>
~~~

命令先恢复维护文件，通过本机 HTTPS 分别核对会话接口、工作台和控制台。安装器取得服务操作锁后再次核对这三条路由。任一路由未确认维护时，不关闭本轮批准，不停用服务。确认后才关闭批准轮次，停代理、停店铺并移除两项开机启动和服务注册。

停服后还会复验三条路由。此时若复验失败，已停用的服务不会自动启动，已关闭的批准也不会重新开放。请先核对服务和入口，修复配置后重试撤回，补领原轮次收据。成功后交回 `withdrawn.json`。安装目录、站点配置、配对凭据及两库保留。顾客暂时无法交易，旧服务需按第 7 节手动恢复。

**撤回前的批准不能用于再次启动。** 本站安装目录在接受安装时保存批准轮次，撤回只关闭已接受的轮次。未使用的批准文件仍须由管理员收回。重复撤回会补发最近关闭轮次的收据，不要删除或还原旧的 `credentials/approval-state`。移出旧批准文件并妥善归档。再次启用前，先让店主核验撤回收据，重新核对当前数据、维护状态和备份，再由店主点击“重新批准安装和切流”并交付新的 `approval.json`。自动路线不可用手动 `rollback` 代替 `withdraw`。

## 5　沿用手动切流路线

1. 管理员按旧站流程暂停本店 Revive 路由，在维护期完成第 3 节的离线交接。手动路线无需建立专用维护片段。依次执行以下命令，第一项通过才继续。

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs inspect &&
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs install
~~~

2. `install` 仅准备并复验本站目录。交回 `receipt.json`，请店主完成业务规则检查和启动批准。将有效的 `approval.json` 按第 2 节放妥，确认旧写入服务仍处于停止状态。

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs activate
~~~

3. `activate` 启动并登记两项开机服务。管理员审阅生成片段，按第 3 节的路由边界，在本店 HTTPS `server` 中直接引用下面的文件。两条路线的 include 不得并用。

~~~nginx
include /opt/revive-sites/<id>/nginx.conf;
~~~

~~~sh
sudo /usr/sbin/nginx -t && sudo /usr/bin/systemctl reload nginx
~~~

4. 核对官网、店铺和顾客访问，再验证本机入口并交回 `active.json`。

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs verify
~~~

5. 手动撤销时，先由管理员暂停并验证本店维护入口，排空在途交易。再执行以下命令解除本站双服务。`rollback` 不会调整 Nginx，后续按第 7 节恢复。

~~~sh
sudo /opt/revive/node /root/revive-kit-<id>/connect.mjs rollback
~~~

## 6　可选的 SSH 自动回传

管理员在**运行接入中心的电脑**上，从项目根目录执行当前页面提供的完整命令。保留页面和启动器，使用 Node 24。该命令会在服务器实际执行所示操作，请先完成对应步骤的所有准备。已在服务器执行过的操作直接交回收据。

- 只使用已有受控管理员账号和 SSH 别名 `revive-<id>`。先通过独立可信渠道核对服务器身份、主机密钥指纹及 `known_hosts` 记录，确认使用获准的客户端密钥。密钥变化时停止核查。禁止开启 root 密码登录或关闭主机密钥检查。
- 远端必须已按第 1 节解包到固定路径，且管理员已有针对具体命令的 `sudo -n` 权限。不要为此授予任意 Node 命令免密权限。无相应权限时使用已有交互式管理员会话并手工导入收据。
- 页面会根据本机系统生成 Windows PowerShell 或 Bash 命令。命令在调用 SSH 前运行本机接收器的 `--check`，核对 Node 版本、会话、本站编号、步骤与进度。它不锁定整个远程操作，请勿在另一窗口同时修改进度。核对未通过时请先刷新页面。下方为 Bash 预检格式。`PORT` 和 `REVISION` 由页面填写。操作变化后重新复制当前命令，不沿用旧端口或进度编号。

~~~text
node Revive_Defense/onboarding/center/receive.mjs PORT <id> REVISION --check doctor && ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes revive-<id> "sudo -n /opt/revive/node /root/revive-kit-<id>/connect.mjs doctor --report" | node Revive_Defense/onboarding/center/receive.mjs PORT <id> REVISION
~~~

`--report` 放在末尾，适用于 `doctor`、`install`、`deploy`、`verify`、`withdraw`。切流和撤回仍须携带本站确认参数。服务器先保留收据，再从标准输出发送一份给本机接收工具。不要合并标准错误和标准输出。回传失败不代表服务器操作失败，请核对实际状态并手工导入刚生成的收据，勿重复切流或撤回。

## 7　故障核对与恢复旧服务

- 收据不会覆盖旧文件。请以本次输出为准，例如 `active-1.json`。已有安装会复验同版本文件。遇到版本不一致、目录残缺或未知配置，保留现场，禁止删除服务目录重来。
- 切流验收失败会尝试恢复原维护片段并重新核验。仅当确认本站维护状态时，才解除本次新启动的服务和自启项，保留当前批准供重试。已有在线服务重试失败不会自动停服。无法确认维护时，必须先核实实际入口和双服务状态，禁止启动旧写入者。撤回中断时磁盘文件和正在服务的入口可能不同。先从本机 HTTPS 确认实际入口，再核对两个单元。未确认维护前不要停服务。交易超时或返回 503 时先查订单状态，不要自动重发。

~~~sh
sudo systemctl show -p LoadState,ActiveState,FragmentPath,DropInPaths,MainPID \
  revive-<id>-store.service revive-<id>-agent.service
~~~

- 如果撤回在移除服务文件后中断，systemd 仍可能保留旧状态。请核对两项原服务均已停止、进程号为 0、无未知覆盖或新写入者，并核对单元和链接的实际归属。确认只有管理器状态滞后，且允许重载本机单元配置时，管理员可执行 `sudo systemctl daemon-reload`，复查后按原路线重试撤回。未收到本轮匹配的收据前，不要认定撤回完成。
- 单元归属或状态异常时，禁止批量停止进程或替换单元。新控制套接字为 `/run/<id>-control/policy.sock`，原固定路径的控制命令不会自动指向本站。
- 保持维护，确认没有其他写入者。按交接记录锁定两个状态目录，核对最新检查点、权限和交易。旧服务如需合并存放，按原迁移流程交还最新事件库，保留所有已完成交易。只在确认新服务已停用后恢复旧受保护服务，核验健康后恢复原路由。先检查配置再平滑重载，复核官网、顾客访问、订单和防护状态。
