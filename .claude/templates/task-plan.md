# <Feature/Module Name> — Task Plan

**依据**: `docs/engineering/architecture/<feature>-architecture.md`
**编写日期**: <YYYY-MM-DD>
**总任务数**: N
**预估工期**: <estimate>

---

## 任务总览

### Backend Tasks

| # | Task | Depends On | Complexity | Acceptance |
|---|------|------------|------------|------------|
| B-A1 | <task> | — | ⭐⭐ | <criteria> |
| B-A2 | <task> | B-A1 | ⭐⭐⭐ | <criteria> |

### Frontend Tasks

| # | Task | Depends On | Complexity | Acceptance |
|---|------|------------|------------|------------|
| F-A1 | <task> | B-A2 | ⭐⭐⭐ | <criteria> |

---

## 执行顺序

```
B-A1 (DB migration)
  ↓
B-A2 (API endpoint)
  ↓
F-A1 (Web)
  ↓
F-A2 (Web)
```

---

## 详细任务

### B-A1: <Task Name>
- **Agent**: Backend Agent
- **Type**: Migration
- **Description**: <详细描述>
- **Files**: `migrations/NNN_<name>.sql`, `scripts/run-migration-NNN.js`
- **Acceptance**: <具体验收条件>
- **Estimate**: <时间估算>
