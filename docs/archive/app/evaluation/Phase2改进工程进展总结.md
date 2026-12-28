# Phase 2 改进工程进展总结

日期：2026-10-09  
窗口：Phase 2 收口改进工程 Task 01–06  
基线：`Phase2审计报告.md` 与 `Phase2收口改进工程计划.md`

## 1. Headline

**本批次 6 项任务全部完成，长会话不丢消息，UGC 发布由服务端条款版本最终裁决。**

| # | 变化 | 位置 | 类型 | 状态 | 对读者的意义 |
|---|---|---|---|---|---|
| C-1 | 消息历史增加稳定游标 | marketplace / mailbox | Changed | Done | 超过 500 条仍可向前翻页 |
| C-2 | 长会话夹具覆盖 501 条消息 | 后端路由测试 | New | Done | 分页后消息无重复、无丢失 |
| C-3 | 条款接受按版本存储 | users / migration | New | Done | 当前版本成为发布判定依据 |
| C-4 | 四个 UGC 入口接入发布门禁 | posts / confessions / marketplace / errands | Changed | Done | 未接受条款不会执行 INSERT |
| C-5 | 服务端拒绝映射到双语修正动作 | App 发布表单 | Changed | Done | 用户可打开条款并完成修正 |
| C-6 | Phase 2 验收边界写入记录 | `docs/archive/app/evaluation` | New | Done | 代码证据与外部证据不再混写 |

例行部分：旧路由测试增加门禁 bypass，保留既有业务行为测试；本批次每个修复意图均有 conventional commit。

## 2. What it means

Phase 2 的两个主要代码风险已经关闭：长会话可以继续读取更早消息，发布权限不再依赖客户端缺失状态。服务端仍是最终授权边界，客户端只负责展示状态和引导修正。

这批次证明的是仓库代码和自动化行为。它没有把 migration 已写入误报为线上已部署，也没有把 mock 测试误报为真实账号或设备验收。

## 3. Still open

- 真实环境尚无 migration 执行记录，因此线上条款门禁仍需部署验证。
- 真实买家、卖家和独立无权限账号矩阵仍不完整，因此真实私信和发布契约仍未全验。
- development build 的逐屏设备记录仍缺失，因此不能声明 13.1 设备验收完成。
- 隐私政策与服务条款仍含占位正文，因此不能作为正式上架法律材料。
- 默认并行 verify 的 OOM 与未关闭句柄仍未处理，因此出口命令采用串行回退。
