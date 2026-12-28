# shared 层

Web（`frontend/`）与 App（`app/`）共用的逻辑。

| 目录 | 内容 | 谁能用 |
|---|---|---|
| `api/` | 后端接口封装与 `request.js`；平台注入点 `platform.js` | Web、App |
| `constants/` | 稳定的业务常量 | Web、App |
| `utils/` | 纯函数工具 | Web、App |
| `config/` | 配置 | Web、App |
| `query/` | TanStack Query 的 key 与默认参数 | Web、App |
| `components/` | `.jsx + .css` 组件 | **只给 Web**，App ⛔ 引用 |

## 规则

- 保持与 UI 无关；⛔ 放页面、路由、布局代码。
- App 只通过 `app/src/shared/api.ts` 注入 baseURL 与 token；业务模块直接 import `shared/api/<模块>`。
- `request.js` 抛错时必须保留响应体（App 靠它区分 401 的两种情形）。
- 改 `shared/` 等于同时改 Web 和 App：跑 `npm run verify -- --app`。
- App 对齐 Web 新功能时，缺的接口先从 `frontend/` 抽到这里再用，⛔ 在 App 里另写一套请求。

详见 [08 工程与依赖约束 §4](../docs/design/08-工程与依赖约束.md)。
