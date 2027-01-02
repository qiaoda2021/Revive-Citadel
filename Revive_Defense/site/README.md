# Revive 独立站点代理 · 公开静态文件

需要保护动态页面或 JSON 接口时，请看[动态网站与 API 接入](API.md)，双击 `ApiCheck.cmd` 可单独体验。

店主保留自己的网站。Revive 只处理管理员明确交给它的公开静态页面和资源。控制台与顾客入口分开，关掉网页后代理继续工作。独立包不需要商城、账号库或浏览器插件。

## 先在本机体验

Windows 解压独立站点包，双击根目录的 `SiteCheck.cmd`。源码版需 Node.js 24，可运行 `node Revive_Defense/site/start.mjs trial`。在启动窗口复制访问码，打开窗口所示的本机 `/revive`，粘贴并解锁。按回车再演练一轮。Ctrl+C 结束演练。

每轮有四次本机 HTTP 请求。首次首页通过，清单外的请求在到达样例站前被拒绝，同长度但已改写的首页在交付前被拦截，恢复原文件后首页再次通过。控制台应显示 **2 次通过、2 次拦截、0 次源站故障**。演练在内存中改变样例响应，不改文件、不连接清单域名。演练没有实际公网流量，前置请求头由本机测试程序提供。

## 接入前确认范围

- 独立代理只接受第 1 版静态清单，精确匹配原始 GET 路径。首页写 `/`。清单最多 48 项，单文件最大 8 MiB，总计最大 32 MiB。文件类型限 HTML、CSS、JS、SVG、PNG、JPEG、WebP、ICO 和 WOFF2。HTML、CSS、JS 按 UTF-8 交付。
- 源站应是本机独立 HTTP 服务，使用固定 Host，公开 GET 无副作用、无个性化内容。代理只取完整、未压缩的 200 响应。查询参数、HEAD、Range、重定向、动态内容和登录态均不受支持。保留原站处理登录、交易、API、健康探针及其他未纳入保护的流量。不要把整座动态网站切给此入口。
- 清单来自可信、只读、完整的发布副本。摘要只能证明交付字节与批准版本一致，无法判断批准版本自身是否安全。

```text
顾客 → 原 HTTPS 前置 → 127.0.0.1:9081 站点代理 → 127.0.0.1:9080 原静态服务
店主 → 127.0.0.1:9082/revive 只读控制台
```

## 在隔离副本上预检

以下假设位于解压目录，使用普通服务账号，源站已在本机 9080 运行。将示例域名、已授权的目录和文件列表替换为自己的。便携版用 `.\runtime\node.exe` 代替 `node`。清单、密钥和程序目录均须位于站点公开目录之外。

```sh
node Revive_Defense/onboarding/sites/static.mjs ./approved-release atlas-pages https://pages.example.test ./approved.json / /about.html /assets/site.css
node Revive_Defense/site/start.mjs preflight ./approved.json 9080
```

预检在随机回环端口启动临时代理，逐条 GET 清单内的路径，输出未通过的清单路径及状态码，然后关闭。不会请求外部域名、写入网站或切换入口。未全部通过时，先核对源站版本、Host、压缩、编码和重定向。通过后仍需核对实际 HTTPS 前置和浏览器。

## 启动与撤回

1. 在私有目录生成一份专用前置配置。命令只写全新文件。Linux 使用服务账号持有的 0600 文件，并确认前置管理员可读取。Windows 需预先限制目录访问权限。保护该文件以及可能包含密钥的配置输出。
2. 在私密交互终端启动代理。以下三个端口依次为源站、代理、控制台。它们只使用本机 IPv4 回环。启动不会主动切换网站。

```sh
node Revive_Defense/site/start.mjs key ./front.key
node Revive_Defense/site/start.mjs serve ./approved.json 9080 9081 9082 ./front.key
```

3. 仅在可信本机或专用管理通道内访问控制台，使用启动窗口的访问码。切勿公开转发管理端口、把访问码放入网址、记录终端输出或分享截图。访问码仅保留在页面内存中。退出清除当前页面数据，重启代理后所有旧码失效。程序以前台方式运行，终端关闭会停止服务。
4. 由获授权的管理员保留原入口配置和撤回路径。在隔离 HTTPS 虚拟主机中，仅把已确定的静态路由交给代理。先验证 TLS、Host、方法、原始路径、正常文件和拒绝结果。下面是**单条精确路径**的 Nginx 示意，仅适用于已核验域名和原始访问地址的专用 HTTPS 入口。对其他清单路径分别配置。原有动态路由不动。

```nginx
location = /about.html {
    proxy_pass http://127.0.0.1:9081;
    proxy_http_version 1.1;
    proxy_pass_request_headers off;
    proxy_set_header Host pages.example.test;
    proxy_set_header Range $http_range;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    include /absolute/private/path/front.key;
    proxy_set_header Connection close;
    proxy_next_upstream off;
    proxy_cache off;
    proxy_intercept_errors off;
}
```

前置须拒绝非本站 Host，用可信连接地址覆盖访客自报地址，禁止改写路径、请求方法和失败后回源。不要让公众绕过代理直连受保护文件。只把可公开的文件交给代理。代理不会转发访客凭据，也不会照搬源站响应头。请在 HTTPS 前置保留并逐项核对本站原有的 CSP、HSTS、嵌入限制、权限策略等安全响应头，以及 MIME、字符集和浏览器兼容性。代理设置 `nosniff`、`no-store` 和 `no-referrer`。依赖上游自定义头或可变内容时保留原入口。

5. 确认原站正常后，按批准范围安排切换。发布新文件前先在隔离环境核对新清单和源站版本。清单在启动时读取，变更需启动匹配的新实例，再由管理员切换。未同步更新会导致合法文件被拒绝。
6. **撤回**时先恢复原前置配置和安全头，核对原始页面、资源及证书，确认流量已离开代理，再按 Ctrl+C 停止进程。不要在代理仍承接请求时直接关闭窗口。源站不由代理启停。

## 看懂控制台

- 仅统计经过这个代理进程的记录。入口拒绝、响应不一致及限流计入防护拦截。源站非 200、中断、超时和不支持的响应单列为故障。次数不代表用户数或攻击数。页面的“随后校验通过”表示该路径在所选时段内最近一次源站核验通过，不保证下次访问结果。
- 控制台前台每 5 秒刷新。6 或 24 小时统计最多覆盖本次运行的最近 5 万次决定，明细最多 100 条拦截或故障。记录只在内存中，重启清空，超出容量会提示。未知路径、地址、凭据和正文不进入报告。限流按来源在内存中计数。连接在 HTTP 解析前被拒绝、未完成交付或未经过代理的流量不在统计内。
- 复用现有访问策略。正常静态资源每个来源初始 48 次、每秒恢复 12 次，同来源最多 16 个并发。异常请求另计额度。代理最多同时预留 32 MiB 文件缓冲，默认 5 秒回源期限，超时不重试。

## 从完整源码复验和打包

```sh
node --test Revive_Defense/site-proxy.test.mjs Revive_Defense/site-run.test.mjs Revive_Defense/site-dynamic.test.mjs
node --test Revive_Defense/site/ui.test.cjs Revive_Defense/site/tls.test.cjs
node Revive_Defense/site/pack.mjs /absolute/new-site-folder
```

浏览器和 HTTPS 联测都需要 Edge 和可由 Node 加载的 Playwright。TLS 测试还需要 OpenSSL，在本机创建临时证书与 HTTPS 前置，完成后关闭测试服务。Windows x64 可用 `.\Revive_Defense\ready\portable.ps1 -SiteOnly -Destination C:\Temp\ReviveSite` 从已安装、签名有效的 Node 24 构建便携包。站点包同时含静态和动态模式。包内 SHA256SUMS 用于检查文件完整性，请另行核实来源。
