# 通用网站接入：静态站与 Node.js

先用授权的本地清单回答两个问题：**这次发布改了哪些文件？谁能访问哪条路由？** 检查不依赖商城数据库，也不会访问清单中的域名、修改网站或启用线上防护。商城的订单、库存与 SiteDNA 验证仍走[接入向导](../../ready/README.md)，不使用这里的清单。

## 从静态清单到代理

在完整源码中，[独立站点代理](../../site/README.md) 可以使用同一份静态清单核验本机源站，在文件交付前按长度和摘要检查内容。代理需要另行启动，接入中心的清单演练不会自动启用代理。仅有配套商城便携包时，请另取独立站点包或完整源码。

已有 Node.js 路由清单也可放入[动态接入配置](../../site/API.md)的 `manifest` 中，另填私有身份查询、会话名称、HTML 页面和可选字段规则。独立代理通过回环 HTTP 连接原应用。下文的 `protectNode` 仍可单独用在应用进程内。

## 第一次试用

1. 使用 Node.js 24（本机验证版本 24.22.1）。Windows 双击 [Connect.cmd](../../../Connect.cmd)，在向导中点 **通用网站接入**。已有店铺进度也可以使用，不要点“重新开始”。
2. 选择 **Node.js** 示例，选会员和 `POST /publish`，应显示拒绝；改成站主再试，应允许。改成 `POST /orders`，站主应被拒绝。每条路由会自动做 10 次本机判定：三种身份、三种身份各自更改方法或添加查询参数，以及一个未知身份。**这些判定只复验清单本身，不代表实际网站已执行规则。**
3. **下载清单**保存当前版本。下次先导入新文件，再点 **选择旧清单**。仅允许对比类型、站点编号、HTTPS 来源都相同的两份清单；旧版在前，新版在后。可看到路由增删、角色变化或静态文件的字节数与 SHA-256 变化。
4. 关闭窗口即可回到原来的店铺接入步骤。清单经当前已解锁的回环接入中心在内存处理，关闭会清空界面；自行下载的 JSON 不会自动删除。清单不是授权证明，请用自己有权处理的数据，不要导入请求记录、凭据、源码或客户信息。

[桌面演练](evidence/desktop.png) · [手机演练](evidence/mobile.png)

## 静态站：从本地发布副本生成

从项目根目录运行以下命令。Windows 便携版请将命令开头的 `node` 换成 `.\runtime\node.exe`。示例的三个文件位于 [samples/public](samples/public)，预期结果见 [pages.json](samples/pages.json)。输出必须是发布目录外的全新文件，已有文件不会被覆盖。

~~~sh
node Revive_Defense/onboarding/sites/static.mjs ./Revive_Defense/onboarding/sites/samples/public atlas-pages https://pages.example.test ./my-pages.json / /about.html /assets/site.css
~~~

改用自己的发布目录、站点编号、HTTPS 来源和**逐条列出的公开路径**。仅使用可信、本地、生成期间无人写入的发布副本，不要选择共享盘、符号链接或包含私有数据的目录。工具不遍历目录、不执行网页，只读取所列普通文件的原始字节。未列出的文件即使发生变化也不会出现在对比中。请在每次发布后重新生成清单，再用上次保存的可信版本对比；不要把摘要相同视作页面安全证明。

- 首页必须是非空的 `index.html`，清单里写 `/`，不重复写 `/index.html`。其他扩展名：html、css、js、svg、png、jpg、jpeg、webp、ico、woff2。
- 只接受公开 GET；路径不允许仅大小写不同的重复项。单个文件最多 8 MiB，合计最多 32 MiB。每条记录额外包含 `bytes` 和 64 位小写十六进制 `sha256`。浏览器只读取清单，不读取发布目录。

## Node.js：声明固定入口

复制 [node.json](samples/node.json) 并按自己的应用修改。两种清单均为 UTF-8 JSON，每份不超过 22 KiB。仅允许 `version: 1`、`kind`（`node` 或 `static`）、`site` 和 1–48 条 `routes`，不接受额外字段。

- `site.id` 为 2–20 位小写英文字母、数字或短横线，首位为字母。把 `site.origin` 写成规范 HTTPS 来源，如 `https://node.example.test`，无需末尾斜杠，不填 IP、账号或网页路径。
- 每条路由用 `method` + `path` 精确匹配。方法为 GET、POST、PUT、PATCH 或 DELETE。路径以 `/` 开头，最长 160 字符，每段 1–64 个英文字母、数字、点、下划线或短横线，以字母或数字开头，不含连续的点或结尾的点。不接受通配、动态参数、查询串和编码字符。
- `access` 为 `public`（三种身份都可访问，仅 GET）、`member`（仅会员）或 `owner`（仅站主）。会员和站主的权限相互独立。应用必须保证公开 GET 没有写入副作用。

### 可选：在应用测试副本接入请求监听器

以下是集成结构，不会启动服务器。参数由宿主应用提供：`identify` 只读取已验证的服务端会话，`handle` 为原业务处理函数。先逐项核对清单与原路由，再用虚构数据在隔离副本回归允许和拒绝的请求。

~~~js
import {createServer} from 'node:http';
import {protectNode} from './Revive_Defense/onboarding/sites/node.mjs';
import manifest from './Revive_Defense/onboarding/sites/samples/node.json' with {type:'json'};

export function makeTestServer(identify, handle) {
  return createServer(protectNode(manifest, {identify, handle}));
}
~~~

- 将返回的监听器用作唯一的 HTTP/1 请求入口，不再并列注册未受控处理函数。它要求一个与来源一致的 Host（含非默认端口），精确匹配原始方法和路径。不要使用路径重写、方法覆盖或透传另一条路由；不支持 HEAD、OPTIONS、升级连接或 CONNECT。
- `identify(req)` 可异步返回 `guest`、`member` 或 `owner`，不得从客户端自报角色推断权限、改写请求或消费请求体。未登录的访客需明确返回 `guest`。身份未知会拒绝，识别异常返回 503；未声明的入口不交给业务。
- 通过后调用一次 `handle(req, res, role)`，不会在失败后重试写入。宿主仍须负责 TLS、认证与会话、CSRF、业务对象归属、请求体限制、超时和响应；路由权限不能替代“本人只能读自己的订单”等检查。清单只在创建监听器时读取，不会被浏览器热更新。

## 验证与撤回

以下为开发测试，需要完整源码。在仓库根目录执行。第二条还需本机安装 Edge 和可由 Node 加载的 Playwright。

~~~sh
node --test Revive_Defense/site-adapters.test.mjs
node --test Revive_Defense/onboarding/center/ui.test.cjs Revive_Defense/onboarding/sites/ui.test.cjs
~~~

只做演练时关闭窗口即可。若在测试应用中接入了监听器，恢复此前已验证的入口和配置，再重新运行原有回归测试。无需迁移数据库或修改已有店铺授权。
