# 团队协作

本目录存放 Stage 2 协作规则副本。通用协作规则以 [`../../team/`](../../../governance/team/) 为主版本；本目录若与主版本不一致，先同步再分发任务。

## Stage 2 的 Agent 统一工作流

甲乙丙丁戊的 Agent 均使用 [`yejianqin61-cell/easy-workflow`](https://github.com/yejianqin61-cell/easy-workflow) 的技能集合。仓库当前 `main` 提交为 `2d501095d919d2e1960ae7caf860b8cafd6c7686`（2026-10-28 核对）；派发任务时记录实际安装提交，五人使用同一提交。成员自行安装并在开工汇报中写明版本。

- 需求拆阶段用 `easy-plan`；任务书与逐项执行用 `easy-task-act`。
- 未决事项用 `easy-registry`；阶段总结用 `easy-summary`；复核用 `easy-audit`。
- `easy-diagram` 和 `easy-report` 只在图或 HTML 报告能帮助审阅时调用。
- Agent 在任务汇报中写出所调用的 skill 名称、对应产物和验证结果。skill 约束不能替代 Stage 2 已裁决的产品与接口契约。

成员自行运行 `npx skills add yejianqin61-cell/easy-workflow -g -y`，并在首次任务汇报中列出已安装的 skill 与仓库提交。该仓库 `README.zh-CN.md` 目前仍使用旧仓库名 `easy-output`，派发时以本节的 `easy-workflow` 仓库地址和实际提交为准。若仓库 `main` 已更新，团队先统一新提交再开始下一批任务。

## 五份手册（按角色选读）

| 文档 | 回答什么 | 谁必读 |
|---|---|---|
| [团队协作契约](团队协作契约.md) | **规则**：分支模型、提交规范、PR 要求、文档规则、数据库规则、密钥纪律、上线与回滚 | **所有人**（先读这份） |
| [本地开发环境手册](本地开发环境手册.md) | **怎么跑起来**：依赖、`.env`、两条迁移命令、启动自检、以及"注册收不到验证码"的三条绕过路径 | 新成员、协助者 Agent |
| [协助者 Agent 守则](协助者Agent守则.md) | **AI 协助者的底线**：写作用域、Git 禁令、验证门槛、五段式汇报、必须停下来的四类情形 | **每个 AI Agent** |
| [Git 协作手册](Git协作手册.md) | **具体怎么敲**：初始化、每日循环、提交、PR、冲突处理、事故对照表 | 提交代码的人与 Agent |
| [条款门禁与数据库迁移复盘](条款门禁与数据库迁移复盘.md) | **怎么复盘真实故障**：条款门禁、迁移依赖、目标库核验、Web 与服务端联动 | 处理迁移或发布故障的人 |

**新人顺序**：契约 → 本地开发环境手册 →（跑通后）→ Git 协作手册。
**Agent 顺序**：协助者 Agent 守则 → 契约 → 本任务所属层的 README。

> Git 的原理与命令教程见 [`docs/ops/git/`](../../../ops/git/)。
