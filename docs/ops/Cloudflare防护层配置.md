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

- 条件：URI Path starts with `/api`。免费版不能按域名选；不要写成 `/`，否则校园网同学看图也会被算进去
- 按 IP 计数，10 秒内超过 **200** 次就 Block，持续 10 秒（免费版只有这一档）

校园网很多人共用一个出口 IP，不要设太低。

## 5.1 Cloudflare 封掉 Tor

2027-01-01 猜密码和刷验证码的一千多个 IP 抽查都是 Tor 出口（用 Tor 官方名单核对）。Security → Security rules → **Custom rule**：

- 条件：`(ip.src.country eq "T1")`，`T1` 是 Cloudflare 给 Tor 的代号
- 动作：Block

刷图的固定 IP 也写在这条里：`or (ip.src in {…})`。

## 5.2 图片域名

图片桶（R2）绑定 `img.xmumdorm.com`，Railway 变量 `PUBLIC_ASSET_BASE_URL` = `https://img.xmumdorm.com/jack-dorm-assets`，图片由 Cloudflare 缓存，防止有人刷图产生读取费用。

- 自定义规则 `img-no-query`（Block）：`(http.host eq "img.xmumdorm.com" and http.request.uri.query ne "" and not (starts_with(http.request.uri.query, "t=") and len(http.request.uri.query) eq 15))`。随机参数会绕过缓存；`?t=<13 位时间戳>` 是 `utils/assets.js` 自己加的，要放行。
- `r2.dev` 开关先别关：商品图、收款码、订单快照等约 40 条旧数据写的是旧地址。

不要对 `api.xmumdorm.com` 开 Bot Fight Mode 或 Under Attack：App 过不了网页挑战，会连不上。

## 6. 切换网页和 App

- 先用国内网络打开 `https://api.xmumdorm.com/health` 实测速度，太慢就不切。
- 代码里的地址（App、打包工作流）已改成新域名。`www` 下的 `/api/*` 不再转发，直接回 404：转发会藏住攻击者的 IP，还消耗 Vercel 流量。
- 网页：先把 Vercel 变量 `VITE_API_BASE_URL` 改成 `https://api.xmumdorm.com`，再合并代码，合并后的部署会用上它。
- App：重新打包发新版。

## 7. 关掉 Railway 旧地址

只加 `CF_ONLY=1` 不够：请求仍会到后端，拒绝也花流量费。要让旧地址整个不通。关之前确认：

1. `curl -s -D - -o /dev/null https://api.xmumdorm.com/health` 的结果里有 `x-origin-verified: 1`（两边密钥一致）。
2. 两个收信 Worker（`mail-verify`、`school-mail`）的 `INGEST_URL` 已改成 `https://api.xmumdorm.com/...`。
3. 新版 App 已发出。旧版 App 走旧地址，关掉后用不了。
4. 支付平台后台登记的通知地址已换成新域名（开通付费功能后才有）。

做法：把旧地址的端口改成没人监听的端口（如 `9`），能随时改回 `8080`。这样仍有少量拒绝连接的流量，所以再把它改成随机名字；**原名不一定能要回来**。

已于 2027-01-01 完成：端口 `9`、已改名、`CF_ONLY=1` 已开。

## 8. 被攻击时通知

- **后端邮件**：Railway 变量 `ALERT_EMAIL` 填收件邮箱，不填就不发。一分钟登录失败 30 次、十分钟发码被拒 20 次、一分钟限流 100 次，任一条就发信。同一种攻击 30 分钟一封，每天最多 10 封（和验证码共用 Resend 每天 100 封的额度，验证码最多用 85 封）。代码在 `services/attackAlert.js`。
- **Cloudflare 邮件**：Notifications 里的 HTTP DDoS Attack Alert，只管大规模攻击。
- **Railway 邮件**：Workspace → Usage 的 Custom email alert。

被 Cloudflare 拦下的请求到不了后端，后端不会通知；后端整个挂掉时也发不了。

## 出问题怎么退

- 网页全部打不开：先删 Railway 的 `CF_ONLY`，再检查两边密钥。
- 关掉旧地址后异常：把它的端口改回 `8080`。
- 大量同学被限流：检查两边密钥是否一致。不一致时后端会把 Cloudflare 当成用户。
