# Web 端设计入口

> 最后核对：2026-12-18。Web 与 App 是**两套视觉**：App 自建暗色优先的令牌（见上级 [设计文档集](../README.md)），Web 是**纯亮色**、正在迁移 RetroUI。两端只要求信息架构、术语、数据契约、品牌标志与文案语气一致（宪法 5.1）。

| 文档 | 讲什么 | 状态 |
|---|---|---|
| [retroui-rollout-plan.md](retroui-rollout-plan.md) | 广场与食堂的 RetroUI 全量组件改造计划（原则：能用 RetroUI 的绝不手写） | **现行**：Web 视觉迁移的方向 |
| [Web前端视觉语言统一设计方案.md](Web前端视觉语言统一设计方案.md) | 浅色、活泼、校园风的统一视觉语言 | 2026-08 定稿；与 RetroUI 冲突处以 RetroUI 计划为准 |
| [Web桌面化布局规范.md](Web桌面化布局规范.md) | 桌面三栏外壳与断点 | 现行；内容归属的术语表见仓库根 [`CONTEXT.md`](../../../CONTEXT.md) |
| [液态玻璃设计体系.md](液态玻璃设计体系.md) | 从 `frontend/` 抽出的玻璃拟态参数与降级策略 | **仅 Web 参考**；⛔ App 用玻璃（[RL-01](../01-设计方向与红线.md)） |
| [Web桌宠设计.md](Web桌宠设计.md) | 桌宠铃湾 Cornie 的形态与行为 | 现行（Web 独有） |

**Web 的硬约束**：
- 令牌在 `frontend/src/styles/tokens.css`（纯亮色，无暗色模式）。是否迁到 `tokens/` 单一创作源待定（TO-CONFIRM C-12）。
- Web 前端编码规则见 [`.claude/rules/frontend.md`](../../../.claude/rules/frontend.md)。
- Web 页面的历史设计与迁移记录已归档到 [`archive/09-Deploy/`](../../archive/09-Deploy/) 与 [`archive/10-ClaudeCode/`](../../archive/10-ClaudeCode/)。
