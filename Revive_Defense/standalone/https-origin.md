# 隔离接入受信 HTTPS 前置代理

原启动器仍用本机模式。仅当店铺以同一个固定 `origin` 启动、且在进入 `workspace` 前校验独立配对密钥 `X-Revive-Link` 时，才使用下面的接口。店铺和代理各自只监听 `127.0.0.1`。

~~~js
import {startAgent} from './agent.mjs';
const origin = 'https://shop.example.test';
const pair = {port: storePort, secret: storeSecret, cookieName: '__Host-revive', available};
const agent = await startAgent(pair, {origin, proxySecret});
// agent.url 是前置代理连接的回环 HTTP 地址。关闭时调用 await agent.close()。
~~~

受信模式默认只接受域名。固定 IPv4 需显式传入 `{origin: 'https://192.0.2.20', fixedIPv4: '192.0.2.20', proxySecret}`。只接受单个规范点分十进制地址，`origin` 必须精确匹配，不能带端口或路径。拒绝回环、通配、地址范围及首段为 0 或大于等于 224 的地址。示例地址仅用于站点标识，连接始终走本机回环。

- 两个密钥分别用 `randomBytes(32).toString('base64url')` 生成，经私有通道分发。由本机监督进程提供 `available()` 判断已配对店铺是否存活。使用原 `agent-process.mjs` 时通过 IPC 发送 `{pair, options}`，其中 `options` 与上述第二参数一致，`pair` 省略函数，店铺断开时通知 `offline`。
- 前置代理核验 TLS 和站点，覆盖 `Host` 为配置的 `origin` 去掉 `https://` 后的值、`X-Forwarded-Proto` 为 `https`、`X-Real-IP` 为实际访客地址、`X-Revive-Proxy` 为 `proxySecret`。保留浏览器原始 `Origin` 和会话 Cookie，勿补写缺失的来源，勿重试写入。密钥和 Cookie 不写日志。
- 身份取自店铺会话。只接受 `__Host-revive`，要求 `Secure`、`HttpOnly`、`SameSite=Strict`、`Path=/` 和现有八小时有效期，注销时清零。商城出站检查仍仅覆盖 `/api/revive/shop`。

在项目根目录运行 `node --test Revive_Defense/standalone/https-agent.test.mjs`。测试用虚构域名、文档示例 IPv4 和内存店铺，在回环 HTTP 上模拟代理头，未验证实际 TLS、浏览器 Cookie 行为或生产部署。
