# XMUMDorm 文档总索引

> 最后整理：2026-12-18。这是全仓库文档的**唯一入口**：先在这里找到位置，再去读原文。
> 现行文档按用途分在 11 个目录里。历史材料全部放在 [`archive/`](archive/README.md)，只读，不作依据。

## 1. 目录

| 目录 | 放什么 | 入口 |
|---|---|---|
| [`governance/`](governance/) | 全仓库宪法（安全、数据库、测试铁律，技术约束）与团队协作手册 | [宪法](governance/constitution/README.md) · [团队](governance/team/README.md) |
| [`design/`](design/README.md) | **App 设计文档集**：10 册分册（规则编号 `AU-` `RL-` `VS-` …）、原文 `authority/`、原型截图 `prototype/`、Web 设计 `web/` | [设计索引](design/README.md) |
| [`product/`](product/) | 产品范围：**全阶段排期**、App 页面清单、**App 与 Web 功能对齐清单**、需求、权限、产品基线 | [排期](product/App全阶段排期与issue预拆分.md) · [issue 执行安排](product/App-issue执行安排.md) · [对齐清单](product/App与Web功能对齐清单.md) · [页面清单](product/App页面清单与结构盘点.md) |
| [`specs/`](specs/README.md) | spec + issue 的流程与模板；新能力的 spec 放这里 | [规范](specs/README.md) |
| [`engineering/`](engineering/) | 后端与 Web 的架构（API、导航、产品架构）和模块设计（M01–M10） | [模块](engineering/modules/README.md) |
| [`testing/`](testing/README.md) | 测试体系、门禁、**渐进式测试沉淀机制**、App / Web 验收记录、安全检测 | [测试体系](testing/README.md) |
| [`lessons/`](lessons/README.md) | **教训登记册**（每次纠错一行）与事故复盘 | [登记册](lessons/教训登记册.md) |
| [`registers/`](registers/) | 跨文档的活登记册：待所有者确认（TO-CONFIRM）、待办（TODO）、依赖准入 | [TO-CONFIRM](registers/TO-CONFIRM.md) · [TODO](registers/TODO.md) |
| [`research/`](research/) | 做决定前的调研（App 设计调研 00–06、基座、组件层、图标、私聊）与结论（R1–R3） | [App 调研](research/app/README.md) |
| [`records/`](records/) | 已完成工作的实现记录与审计报告 | [实现记录](records/implement/README.md) |
| [`ops/`](ops/) | 发版、APK 构建、预览、Git 操作指南、商城上线配置 | — |
| [`archive/`](archive/README.md) | 历史文档（只读） | [归档说明](archive/README.md) |

## 2. 我要找……

| 我要 | 去哪 |
|---|---|
| 开始写一个新功能 | [specs/README](specs/README.md) → [设计索引](design/README.md) → [对齐清单](product/App与Web功能对齐清单.md) |
| 某条设计规则的原文与编号 | [设计索引](design/README.md)（按前缀找分册） |
| 原型长什么样 | [原型屏索引](design/09-原型屏索引.md) |
| 现在在哪个阶段、下一步做什么、有哪些 issue 可领 | [全阶段排期与 issue 预拆分](product/App全阶段排期与issue预拆分.md) |
| 某个 issue 能不能现在开工、能和谁并行、在等谁 | [issue 执行安排](product/App-issue执行安排.md) |
| App 有哪些页、哪些还没做 | [页面清单](product/App页面清单与结构盘点.md) · [对齐清单](product/App与Web功能对齐清单.md) |
| 规则冲突时听谁的 | [00 权威与优先级](design/00-权威与优先级.md) |
| 什么还等着所有者拍板 | [TO-CONFIRM](registers/TO-CONFIRM.md) |
| 怎么验证我的改动 | [测试体系](testing/README.md)（`npm run verify`） |
| 修完一个 bug 之后还要做什么 | [渐进式测试沉淀机制](testing/渐进式测试沉淀机制.md) |
| 前人踩过的坑 | [教训登记册](lessons/教训登记册.md) |
| 能不能加这个依赖 | [依赖准入登记](registers/App依赖准入登记.md) · [08 工程与依赖约束](design/08-工程与依赖约束.md) |
| 本地跑起来 | [本地开发环境手册](governance/team/本地开发环境手册.md) · [本机预览与自测](testing/app/本机预览与自测.md) |
| Agent 能做什么、不能做什么 | [协助者 Agent 守则](governance/team/协助者Agent守则.md) |
| 改数据库 | [数据库变更铁律](governance/constitution/policies/数据库变更铁律.md) |
| 打测试 APK / 发版 | [`ops/release/`](ops/release/) |

**按后端 / Web 模块**：

| 模块 | 设计 | 测试报告 |
|---|---|---|
| M01 广场 | [设计](engineering/modules/M01-广场) | [测试](testing/web/reports/广场模块测试报告.md) |
| M02 树洞 | [设计](engineering/modules/M02-树洞) | — |
| M03 食堂 | [设计](engineering/modules/M03-食堂) | — |
| M04 等级系统 | [设计](engineering/modules/M04-等级系统) | [测试](testing/web/reports/等级系统测试报告.md) |
| M05 组织系统 | [设计](engineering/modules/M05-组织系统) | [测试](testing/web/reports/推送关于组织测试报告.md) |
| M06 管理员后台 | [设计](engineering/modules/M06-管理员后台) | [测试](testing/web/reports/举报与管理员后台测试报告.md) |
| M07 一站式平台 | [设计](engineering/modules/M07-一站式平台) | [测试](testing/web/reports/一站通模块测试报告.md) |
| M08 二手市场 | [设计](engineering/modules/M08-二手市场) | [测试](testing/web/reports/二手市场模块测试报告.md) |
| M09 万能墙 | [设计](engineering/modules/M09-万能墙) | — |
| M10 学习资料（App 不做） | [设计](engineering/modules/M10-学习资料) | — |

## 3. 新文档放哪

| 文档类型 | 放到 |
|---|---|
| 新能力的需求与验收 | `specs/<领域>/<能力>.md` |
| 改设计规则 | 改 `design/authority/` 原文与对应分册，两边放在同一个 PR |
| 调研 | `research/` |
| 做完一件事的记录 | `records/implement/` |
| 审计报告 | `records/audits/` |
| 事故复盘 | `lessons/incidents/`，并在登记册加一行 |
| 验收与测试报告 | `testing/app/` 或 `testing/web/` |
| 操作指南 | `ops/` |

⛔ 在仓库根目录或 `docs/` 根目录直接新建文档。⛔ 在 `archive/` 里新建或修改文档。

## 4. 旧路径对照（2026-12-18 重组）

旧链接、迁移文件注释（`migrations/*.sql` 不允许修改，里面仍是旧路径）、旧 PR 里提到的路径，按下表找新位置：

| 旧路径（`docs/` 下） | 新路径（`docs/` 下） |
|---|---|
| `00-Constitution/` | `governance/constitution/` |
| `team/`、根目录 `Dorm项目协作规范.md` | `governance/team/` |
| `app/constitution/App设计宪法.md` | `design/authority/App设计宪法.md` |
| `app/design/*` | `design/authority/*`（两份树洞改版计划 → `archive/app/design/`） |
| `03-Architecture/frontend-design/` | `design/web/` |
| `09-Deploy/design-implementation/{Web前端视觉语言统一设计方案,Web桌面化布局规范}.md` | `design/web/` |
| `retroui-rollout-plan.md` | `design/web/retroui-rollout-plan.md` |
| `app/product/App页面清单与结构盘点.md` | `product/App页面清单与结构盘点.md` |
| `01-Requirement/product/` | `product/baseline/` |
| `01-Requirement/`（其余需求） | `product/requirements/` |
| `02-Clarify/permissions/` | `product/permissions/` |
| `02-Clarify/校园商城/` | `product/requirements/校园商城/` |
| `03-Architecture/`（其余） | `engineering/architecture/` |
| `04-Module/` | `engineering/modules/` |
| `app/test/` | `testing/app/` |
| `08-Test/Web端/` | `testing/web/reports/` |
| `08-Test/校园商城/` | `testing/web/校园商城/` |
| `08-Test/安全检测报告-*.md` | `testing/security/` |
| `09-Deploy/{release,校园商城,git}/` | `ops/{release,校园商城,git}/` |
| `app/TO-CONFIRM.md`、`app/TODO.md`、`app/evaluation/App依赖准入登记.md` | `registers/` |
| `app/research/` | `research/app/` |
| `app/evaluation/` 里的 R1–R3 结论、基座事实核对、校方系统 WebView 评估、RN 组件库调研 | `research/app/conclusions/` |
| `07-Implement/` | `records/implement/` |
| `app/evaluation/App第四轮治理审计-2026-11-21.md` | `records/audits/` |
| `experience/` | `lessons/incidents/` |
| `01-Requirement/{README,module-specs,presentation}`、`02-Clarify/`（其余）、`03-Architecture/README.md`、`05-Tasks/`、`06-Analyze/`、`08-Test/`（其余）、`09-Deploy/`（其余）、`10-ClaudeCode/`、`app/`（其余）、`app_stage2/` | `archive/<原路径>` |

## 5. 维护

- **链接**：`node scripts/check-doc-links.mjs`（已接入 `npm run verify`）。移动或改名文档后必须跑。
- **目录变化**（新增一级目录、整体迁移）要同步更新本页。
- 仓库根目录的 [`CONTEXT.md`](../CONTEXT.md) 是 Web 桌面化外壳的领域术语表，留在原处。
- `.claude/agents/` 里的 Agent 定义仍写着旧的分层路径（`01-Requirement/` 等），按上表理解即可。
