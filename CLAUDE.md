# XMUMDorm（厦马小筑 / Dorm）

Monorepo：Express 后端 + React Web + Expo React Native App，Web 与 App 共用 `shared/`。
团队按 **spec + issue** 运作，文档先行。

## 先读哪里

| 要做的事 | 先读 |
|---|---|
| 找任何文档 | [`docs/README.md`](docs/README.md)：总索引、「我要找……」寻址表、旧路径对照 |
| 写 App 界面 | [`docs/design/README.md`](docs/design/README.md)：设计文档集，规则带编号（`RL-` 红线、`VS-` 视觉、`NV-` 导航、`CP-` 组件、`IX-` 交互、`CW-` 文案、`AX-` 无障碍、`EN-` 工程、`PR-` 原型屏） |
| 开新功能 | [`docs/specs/README.md`](docs/specs/README.md)；App 补齐 Web 能力看 [对齐清单](docs/product/App与Web功能对齐清单.md) |
| 修完一个问题 | [渐进式测试沉淀机制](docs/testing/渐进式测试沉淀机制.md)：写回归测试，登记 [教训](docs/lessons/教训登记册.md) |
| 协作与 Agent 边界 | [`docs/governance/team/`](docs/governance/team/README.md)：团队协作契约、本地开发环境手册、协助者 Agent 守则、Git 协作手册 |
| 等所有者拍板的事 | [`docs/registers/TO-CONFIRM.md`](docs/registers/TO-CONFIRM.md) |

**规则冲突时**：按 [design/00 权威与优先级](docs/design/00-权威与优先级.md)。全仓库技术铁律在 [`docs/governance/constitution/`](docs/governance/constitution/README.md)，App 设计以 [App 设计宪法](docs/design/authority/App设计宪法.md)（v1.6）为准。

## 铁律（摘要）

1. **验证后才算完成**：收尾前跑 `npm run verify`（动了 `app/` `tokens/` `shared/` 加 `-- --app`）。
2. **新路由必须有测试**：[测试铁律](docs/governance/constitution/policies/测试铁律.md)。
3. **结构变更只走迁移**：`migrations/NNN_*.sql` + runner 脚本，⛔ 手工 ALTER，⛔ 改已部署的迁移（[数据库变更铁律](docs/governance/constitution/policies/数据库变更铁律.md)）。
4. **后端路由是 CommonJS**。
5. **App 视觉只来自令牌或消费令牌的组件**；⛔ 渐变、⛔ Emoji 图标、⛔ 套壳组件、⛔ 说明性文案（[01 红线](docs/design/01-设计方向与红线.md)）。
6. **App 依赖用 `npx expo install`**；⛔ `npm overrides` 压低 Expo 工具链依赖（[08 工程约束](docs/design/08-工程与依赖约束.md)）。
7. **Git**：⛔ `git add .` / `-A`、强推、`reset --hard`、`clean`、直推 main（钩子会拦）。
8. **每次开工先确认当前波次**：当前波次由 yjq 在群里宣布，Agent 看不到群，**必须先问你的人类**；只做该波次及之前的 issue，⛔ 超前实现（[Agent 守则](docs/governance/team/协助者Agent守则.md) 铁律 8、[issue 执行安排](docs/product/App-issue执行安排.md)）。
9. **开工即标「已开工」**：动手的同时给 issue 加 `已开工` 标签、assign、留开工评论（铁律 9）。
10. **App 界面按原型做，在模拟器上看过才算完**（[设计 09 §1.1](docs/design/09-原型屏索引.md)、[本机预览与自测](docs/testing/app/本机预览与自测.md)）。

## 验证门禁

- **一条命令**：`npm run verify`，跑 `doc-links` → `lessons` → `routes-cjs` → `server-load` → `jest` → `web-lint`。
  - `--app` 追加 `app-typecheck`、`app-jest`、`app-rulers`（四把尺子）。
  - `--full` 跑全部门禁，含 `web-build`。
  - `--only=a,b` 只跑指定门禁；`--json` 输出机器可读结果。
- **退出码**：`0` 全过 ｜ `1` 有门禁未过 ｜ `2` 环境错误（缺依赖 / 超时）。
- **证据**：写入 `.verify/latest.json` 与 `.verify/history/`（已 gitignore）。
- **Stop 钩子**：`scripts/verify.mjs --hook` 按改动范围选门禁：只改文档时只跑文档门禁；动了 App 时追加 App 门禁。同一改动连续失败 3 次后放行，并要求人工介入。
- **Git 守卫**：`scripts/agent-git-guard.mjs`（PreToolUse），命中的操作记录在 `.verify/guard-log.ndjson`。
- ⚠️ 根目录测试**必须带 ESM 开关**：`npm test` 已经带上。直接跑 `npx jest` 会误报 6 个 web 套件失败，那不是代码回归。
- 测试数量以实测为准，不在这里写快照。

## 代码地图

| 部分 | 位置 | 要点 |
|---|---|---|
| 后端 | `server.js`、`routes/`（28）、`middleware/`、`services/`、`database.js` | Express + MySQL；规则见 `.claude/rules/backend.md`、`database.md` |
| 迁移 | `migrations/`（87） | 注释里仍是旧文档路径，按 [docs/README §4](docs/README.md) 对照 |
| Web | `frontend/`（React 19 + Vite + React Router 7 + TanStack Query + Tailwind 4） | 纯亮色；令牌在 `frontend/src/styles/tokens.css`；规则见 `.claude/rules/frontend.md` |
| App | `app/`（Expo SDK 58 + RN 0.88 + expo-router，`src/app` 为路由） | 暗色优先；组件在 `app/src/components/ui`；先读 `app/AGENTS.md` |
| 共享层 | `shared/{api,constants,utils,config,query}` | Web 与 App 共用；`shared/components` 只给 Web |
| 设计令牌 | `tokens/design-tokens.css` → `node scripts/gen-tokens.js` | App 令牌的唯一来源 |
| 测试 | `__tests__/`（根，Jest 30 + Supertest）、`app/src/__tests__/`（jest-expo） | 见 [测试体系](docs/testing/README.md) |

## 环境

- `.env`（不提交）参照 `.env.example`；关键变量 `PORT`、`JWT_SECRET`、`DATABASE_URL`、`PUBLIC_ASSET_BASE_URL`。
- Node LTS，npm。
