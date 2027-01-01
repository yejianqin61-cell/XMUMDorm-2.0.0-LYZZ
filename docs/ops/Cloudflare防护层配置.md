# Cloudflare 防护层配置（后端）

目标：用户 → Cloudflare（拦截、限流、缓存图片）→ Railway。**按顺序做，每步确认正常再往下。**

## 1. 上线代码

带 `middleware/cloudflareOrigin.js` 的版本先部署。没配变量时和以前一样。

## 2. Railway 加域名

后端服务 → Settings → Networking → **Custom Domain**，填 `api.xmumdorm.com`，端口选 `8080`。页面会给出两条 DNS 记录：CNAME 和 TXT，**两条都要加**，少了 TXT 会一直返回 404。

## 3. Cloudflare 加解析

`xmumdorm.com` → DNS → Records，照 Railway 给的填。CNAME 名字是 `api`，**先用灰色云朵（DNS only）**，等 Railway 显示域名已生效，打开 `https://api.xmumdorm.com/health` 看到 `ok`。

SSL/TLS 模式选 **Full**。⚠️ 它管整个域名，改之前先记下原来的值；不要选 Flexible，会无限跳转。

## 4. Cloudflare 加密钥头

1. 本机生成密钥：`openssl rand -hex 32`。只放进下面两处，不要发到聊天里。
2. Rules → Transform Rules → **Modify Request Header** → Create：
   - 条件：Hostname equals `api.xmumdorm.com`
   - 动作：**Set static**，名字 `X-Origin-Secret`，值填密钥
3. Railway 后端变量加 `CF_ORIGIN_SECRET`，填同一个值，部署。
4. 把 DNS 里 `api` 那条改成**橙色云朵**。

## 5. Cloudflare 加限流

Security → WAF → **Rate limiting rules**（免费版只有一条）：

- 条件：URI Path starts with `/`。免费版不能按域名选；网页走 Vercel，不经过 Cloudflare，不受影响
- 按 IP 计数，10 秒内超过 **200** 次就 Block，持续 10 秒（免费版只有这一档）

校园网很多人共用一个出口 IP，不要设太低。

## 6. 切换网页和 App

- 先用国内网络打开 `https://api.xmumdorm.com/health` 实测速度，太慢就不切。
- 代码里的地址（`frontend/vercel.json`、App、打包工作流）已改成新域名。
- 网页：先把 Vercel 变量 `VITE_API_BASE_URL` 改成 `https://api.xmumdorm.com`，再合并代码，合并后的部署会用上它。
- App：重新打包发新版。

## 7. 关掉直连

先确认两边密钥一致：`curl -sI https://api.xmumdorm.com/health` 的结果里要有 `x-origin-verified: 1`，没有就不要往下做。

确认旧版 App 基本没人用了，Railway 加 `CF_ONLY=1` 并部署。之后直连 Railway 地址一律 403。

⚠️ 开之前，网页和 `frontend/vercel.json` 都要先切到新域名，否则网页会打不开。健康检查、收信、支付通知和内部服务不受影响。

## 出问题怎么退

- 网页异常：`VITE_API_BASE_URL` 改回 Railway 地址，重新部署。
- 开了第 7 步后异常：删掉 `CF_ONLY`，重新部署。
- 大量同学被限流：检查两边密钥是否一致。不一致时后端会把 Cloudflare 当成用户。
