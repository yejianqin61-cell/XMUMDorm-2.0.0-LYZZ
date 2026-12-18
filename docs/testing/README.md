# 测试体系

> 最后核对：2026-12-18。**改动前以实测为准**，本页的数字只是索引时的快照。

## 1. 一条命令：`npm run verify`

所有门禁都收在 [`scripts/verify.mjs`](../../scripts/verify.mjs) 里，人和 Agent 用同一把尺子。

| 门禁 | 查什么 | 分组 | 大约耗时 |
|---|---|---|---|
| `doc-links` | docs/ 与根目录 Markdown 没有断链 | core | <1s |
| `lessons` | [教训登记册](../lessons/教训登记册.md)格式合规、守护物路径存在 | core | <1s |
| `routes-cjs` | 后端路由是 CommonJS | core | 数秒 |
| `server-load` | `server.js` 能加载完整路由图 | core | 数秒 |
| `jest` | 根目录 `__tests__/`（后端 + shared + Web 源码守卫），自带 ESM 开关 | core | ~100s |
| `web-lint` | 前端 eslint | core | ~50s |
| `app-typecheck` | App `tsc --noEmit` | app | — |
| `app-jest` | App `app/src/__tests__/` | app | — |
| `app-rulers` | 四把尺子：设计债 / 对比度 / 品牌色阶 / 令牌自校验 | app | 数秒 |
| `web-build` | 前端 `vite build` | full | — |

```bash
npm run verify
```

```bash
npm run verify -- --app
```

```bash
npm run verify:full
```

- `--only=doc-links,lessons` 只跑指定门禁；`--json` 出机器可读结果。
- 退出码：`0` 全过 ｜ `1` 有门禁未过 ｜ `2` 环境错误（缺 `node_modules`、超时）。
- 证据：每次写 `.verify/latest.json` 与 `.verify/history/<时间>.json`（已 gitignore）。PR 里贴 `latest.json` 的摘要。

**什么时候跑哪组**：

| 你改了 | 至少跑 |
|---|---|
| 只改文档 | `--only=doc-links,lessons` |
| 后端 / Web | `npm run verify` |
| `app/`、`tokens/` | `npm run verify -- --app` |
| `shared/`（同时影响 Web 和 App） | `npm run verify -- --app` |
| 发版前 | `npm run verify:full` + 真机冒烟 |

## 2. 自动执行

| 机制 | 做什么 | 配置 |
|---|---|---|
| Stop 钩子 | Agent 收尾时，工作区有相关改动且没验证过 → 按改动范围自动跑：只改文档跑文档门禁；动了 `app/` `tokens/` `shared/` 追加 App 门禁。同一改动连续失败 3 次放行并要求人工介入 | `.claude/settings.json` |
| Git 守卫 | 拦截 `git add .` / 强推 / `reset --hard` / `clean` / 直推 main | `scripts/agent-git-guard.mjs` |
| CI | `app-rulers-and-tests`：四把尺子、App 类型与单测、Web lint 与构建、shared 单测、后端路由门禁 | `.github/workflows/` |
| CI | `app-apk`：手动触发，打测试 APK | `.github/workflows/app-apk.yml` |

## 3. 测试放哪

| 层 | 位置 | 框架 |
|---|---|---|
| 后端路由 / 中间件 / 服务 | `__tests__/routes`、`middleware`、`services` | Jest + Supertest，规范见 [测试铁律](../governance/constitution/policies/测试铁律.md) |
| shared 层 | `__tests__/shared` | Jest |
| Web 源码守卫 | `__tests__/frontend` | Jest（读源码断言） |
| App | `app/src/__tests__`（命名 `<阶段>-<任务>-<主题>.test.ts(x)`） | jest-expo + Testing Library；源码扫描先剥注释（`helpers/sourceScan.ts`） |
| 真机 | `node app/tools/preview/devicectl.mjs smoke`：整趟冒烟要求 JS 0 error / 0 warning | 见 [本机预览与自测](app/本机预览与自测.md) |

## 4. 怎么让测试越积越多

见 [渐进式测试沉淀机制](渐进式测试沉淀机制.md)：每次纠错都要登记教训，并尽量升级成门禁或回归测试。

## 5. 本目录

| 路径 | 内容 |
|---|---|
| [app/](app/README.md) | App 测试用例、逐屏验收记录、安全区与设备矩阵、真实后端契约验证 |
| [web/](web/) | Web 测试报告（`reports/`）、校园商城测试 |
| [security/](security/) | 安全检测报告 |
