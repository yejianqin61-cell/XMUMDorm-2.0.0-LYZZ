# spec 与 issue 规范

> 团队按 **spec + issue** 运作：spec 说清「做什么、按哪条规则做、怎么算做完」，issue 是可以独立领取的一块工作。**不预先分配人**，成员自己领取。

## 1. 流程

```
想法 / 审计发现 / Web 新功能
      │
      ▼
 spec（本目录，一个能力一份）── 引用设计规则编号 + 原型屏 + 对齐项
      │  所有者或模块负责人确认
      ▼
 拆 issue（每个 issue 一个 PR 能做完，几百行以内）
      │  打标签：app / area:* / P0–P2 / ready-for-agent
      ▼
 确认当前波次（yjq 群内宣布）→ 成员领取：评论「我来」并 assign 自己
      │  开工即加 `已开工` 标签 → 开分支 → PR
      │  PR 模板逐项勾选；npm run verify 通过
      ▼
 合并 → 回写文档（AU-06）→ 若中途有纠错，按沉淀机制登记教训
```

## 2. spec 放哪、叫什么

- 路径：`docs/specs/<领域>/<能力>.md`，例如 `docs/specs/商城/学生侧下单.md`。
- 一个 spec 对应一个可交付的能力；大能力拆成多个 spec，不要一份写到底。
- spec 被实现完后**不删**，状态改为「已实现」，并在末尾链接 PR。

## 3. spec 模板

```markdown
# <能力名>

- 状态：草稿 / 已确认 / 实现中 / 已实现
- 对齐项：WP-xx（没有就写「App 独有」）
- 原型屏：PR-xx（没有原型 → 先补原型或线框，登记进 docs/design/09-原型屏索引.md）
- Web 参照：<Web 路由或页面文件>
- 复用 shared：shared/api/xxx.js（缺的写「需从 frontend/ 抽取 xxx」）

## 1. 用户要完成什么
一两句话，写用户动作，不写实现。

## 2. 范围
- 做：
- 不做：

## 3. 约束（引用编号，不复述）
- 设计：RL-xx、NV-xx、IX-xx、CW-xx …
- 工程：EN-xx …
- 合规：宪法 12.x（如涉及 UGC、举报、屏蔽）

## 4. 页面与状态
每屏的四态（加载 / 空 / 错误 / 无网）、游客态、权限态。

## 5. 验收（每条都要能验证）
- [ ] 行为：……（对应哪个自动化测试）
- [ ] 视觉：与 PR-xx 对照截图
- [ ] npm run verify -- --app 通过

## 6. 拆出的 issue
- #xxx …
```

## 4. issue 规则

- **一个 issue 一个 PR**；做不完说明拆得不够细，回到 spec 再拆。
- 标题格式：`[App·P1] <模块>：<要做的事>`（沿用第四轮审计 #154–#187 的格式）。
- 必须写：所属 spec 链接、验收条目、引用的规则编号。缺陷类 issue 用 GitHub 的「缺陷」模板，必须带**复现步骤**。
- **领取**：评论「我来」并把自己设为 assignee；3 个工作日没有进展的领取视为释放（同时去掉 `已开工` 标签）。
- **波次**：只领 yjq 在群里宣布的当前波次及之前的 issue（波次表见 [issue 执行安排](../product/App-issue执行安排.md)）；⛔ 超前实现，包括在当前 issue 里顺手做后面 issue 的东西。
- **已开工**：开始动手的同时加 `已开工` 标签，并留开工评论（当前波次、分支名、打算做到哪）。Agent 也照此执行（[Agent 守则](../governance/team/协助者Agent守则.md) 铁律 8–9）。
- 带 `ready-for-agent` 标签的 issue 表示信息已经足够让 Agent 独立完成。

## 5. 现有可领取的工作

- **先看排期**：[App 全阶段排期与 issue 预拆分](../product/App全阶段排期与issue预拆分.md)（M0–M8，α 01-17 / β 02-05）
- **领之前查顺序**：[issue 执行安排](../product/App-issue执行安排.md)（波次、可并行组、前后依赖、互斥区域）
- 按阶段领取：[milestones M0–M8](https://github.com/yejianqin61-cell/XMUMDorm-2.0.0-LYZZ/milestones)（第四轮总览 #187 已关闭并入排期）
- Web 对齐：[App 与 Web 功能对齐清单](../product/App与Web功能对齐清单.md)（每项先写 spec）
