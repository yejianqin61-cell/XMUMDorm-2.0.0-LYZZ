# 历史归档

> 这里的文档**只读、不作依据**。它们记录了当时怎么想、怎么做，用来追溯决定的来历；现行规则以 [`docs/README.md`](../README.md) 索引的文档为准。

## 归档了什么

2026-12-18 文档重组时，以下内容整体移入本目录，**子路径保持原样**（`docs/<原路径>` → `docs/archive/<原路径>`），方便按旧链接找回：

| 归档路径 | 原来是什么 |
|---|---|
| `01-Requirement/{README,module-specs,presentation}` | 早期需求分层的索引、模块规格、路演材料 |
| `02-Clarify/{README,defects,feasibility}` | 需求澄清阶段的缺陷清单与可行性分析 |
| `03-Architecture/README.md` | 旧架构层索引 |
| `05-Tasks/` | 各模块与各阶段的任务包（Web 治理、通知系统、学习日历…） |
| `06-Analyze/` | 审计、调研、性能分析、阶段计划 |
| `08-Test/{README,regression,reports}` | 旧测试层（回归记录与报告） |
| `09-Deploy/{README,design-implementation,web-migration}` | Web 设计落地与迁移记录 |
| `10-ClaudeCode/` | Web 前端治理的前置设计资料 |
| `app/` | App 设计阶段的任务包（Phase 0–5）、评估、阶段小结、核验记录；两份树洞改版计划 |
| `app_stage2/` | App 第二阶段的契约、需求、审计与团队分工 |

## 规则

1. ⛔ 修改归档文档的内容。发现归档里的结论仍然有效，把它**提炼进现行文档**，并在现行文档里注明来源。
2. 现行文档过时后，用 `git mv` 移进这里，保持原子路径；同时在 [`docs/README.md`](../README.md) 的迁移表里补一行。
3. 链接检查默认不扫本目录（`node scripts/check-doc-links.mjs --all` 才扫）。归档里的断链不修。
