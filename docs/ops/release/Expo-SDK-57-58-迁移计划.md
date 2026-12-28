# Expo SDK 57 → 58 迁移计划

- **日期**：2026-12-04
- **范围**：仅 `app/`（Expo / React Native 客户端）。**不动**根后端与 `frontend/`。
- **触发原因**：2026-12-04 依赖审计建议把 `expo-router` 升到 58.x；它的 peer 依赖全部要求 58.x（`expo-linking ^58.0.17`、`expo-constants ^58.0.16`、`@expo/metro-runtime ^58.0.18`、`react-native-screens ^4.30.1` …），等于整套 SDK 迁移。上轮用 `overrides` 修掉了链路上的漏洞包作为止血，本轮正式做迁移。
- **维护者决策**：单独排期 + 立即开工。

## 一、现状（迁移前基线）

| 项 | 值 |
| --- | --- |
| `expo` | `~57.0.26` |
| `expo-router` | `~57.0.24` |
| `react-native` | `0.86.3` |
| `react` / `react-dom` | `19.2.3` |
| 原生目录 | **无 `app/android` / `app/ios`** → managed workflow（prebuild 产物不入库） |
| 基线验证 | `typecheck` ✅ / `rulers` ✅（34 个 textSafe 令牌）/ `test:ci` ✅ 209 套 2161 条 / `audit --omit=dev` 0 |
| `overrides` | 12 条（含 2 条嵌套），见 `docs/engineering/依赖overrides维护清单.md` |

## 二、目标

- `expo` 抬到 SDK 58，其余 `expo-*` / `react-native` / `react` 由 **`expo install --fix` 对齐**（以实际安装结果为准，不手写版本号）。
- JS 层全绿：`typecheck` / `rulers` / `test:ci` / `expo config --type public` / `expo-doctor`。
- `npm audit --omit=dev` 仍为 0；`overrides` 逐条复查（该删的删）。
- 原生层（prebuild + 构建 + 真机冒烟）**本机无法完成**，作为维护者验收项写清楚。

## 三、阶段

### P0 前置（已完成）

- 确认 `app/package.json` / `app/package-lock.json` / `app/jest.config.js` 在 HEAD 未被改动 → 可用 `git checkout --` 精确回滚。
- 记录基线数字（见第一节）。

### P1 依赖对齐

1. `npm install expo@~58.1.1 --legacy-peer-deps`（先把核心抬上去；此时 `expo-router` 仍是 57，peer 会冲突，所以用 `--legacy-peer-deps` 过渡）。
2. `expo install --fix`（cwd 必须是 `app/`）→ 对齐全部 `expo-*`、`react-native`、`react`、`jest-expo`、`babel-preset-expo` 等。
3. `expo-doctor` → 看是否有 peer / 版本不匹配告警。
4. 再跑一次不带 `--legacy-peer-deps` 的 `npm install`，确认依赖树能干净解析。

### P2 `overrides` 复查（**SDK 升级后必做**）

SDK 58 会整体替换 `expo` / `@expo/cli` / `@expo/config` / `expo-router`，而它们正是 `glob` / `minimatch` / `zod` / `ws` / `uuid` / `decode-uri-component` 这几条覆盖的**依赖方**。升级后必须：

1. `npm run check:overrides`（根目录）→ 看三类变化：
   - **未管到任何边的覆盖** → 上游已不需要，按维护清单第四节流程删掉；
   - **新增的跨破坏性版本** → 上游收窄了范围，需要人工判断；
   - **强制覆盖边消失** → 上游放宽了范围，覆盖可以删。
2. `npm audit --omit=dev`（app）→ 必须仍为 0；若新版本引入新 advisory，记录并处理。

### P3 JS 层验证

| 命令 | 期望 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run rulers`（四把尺子） | 通过 |
| `npm run test:ci` | 全绿（基线 209 套 / 2161 条） |
| `expo config --type public` | 能正常解析（zod 覆盖下的既有冒烟项） |
| `expo-doctor` | 无阻塞性告警 |

### P4 原生层验证（**本机做不到，需维护者执行**）

1. `npx expo prebuild --platform android --no-install` → 生成 `app/android`。
   ⚠️ **仓库 `.gitignore` 没有忽略 `android/` / `ios/`**：验证完要么删除，要么把目录加进 `.gitignore`，**不要把 prebuild 产物提交进仓库**。
2. `npx expo run:android`（或 EAS Build）→ 确认能编译链接。
3. 真机冒烟清单（这些是 JS 层测不到的）：
   - 推送通知（`expo-notifications`）注册与接收
   - `expo-secure-store` 读写（登录态）
   - `expo-image-picker` 选图 / 拍照（`app.json` 里配了权限文案）
   - `expo-sharing` 分享
   - Deep Link（`scheme: xmumdorm` + `expo-router` typedRoutes）
   - `react-native-reanimated` / `react-native-worklets` 动画与手势
   - `heroui-native` / `uniwind` 样式渲染
   - WebView（`react-native-webview`）与图片（`expo-image`）

### P5 收尾

- 更新 `docs/testing/security/安全检测报告-2026-12-04.md` 与 `docs/engineering/依赖overrides维护清单.md` 的数字。
- 提交（**是否推入 PR #193 由维护者决定**：SDK 迁移与 md-pay 代理无关，混进同一个 PR 会让评审变难）。

## 四、风险与应对

| 风险 | 表现 | 应对 |
| --- | --- | --- |
| `jest-expo` 58 / RN 0.88 破坏单测 | `test:ci` 大面积红 | 逐个修；若集中在某一类（如 transform / mock），改 `app/jest.config.js` 的例外名单（沿用「只追加、其余照 preset」的做法） |
| `overrides` 与新上游范围冲突 | `check:overrides` 报新的跨破坏性版本 | 按维护清单判断：上游已修就删覆盖；上游仍锁死就保留并记录 |
| 新版本引入新 advisory | `audit` 重新变脏 | 先看是否可用 `overrides`/直接升级解决；不要用降级解决 |
| prebuild 产物污染仓库 | `git status` 出现 `app/android` | 验证后删除，或加进 `.gitignore` |
| `reanimated` / `worklets` 版本联动 | 动画崩、worklets 报错 | 以 `expo install --fix` 的结果为准，不要单独升其中一个 |
| 无法在本机验证原生层 | 编译/运行时问题只有真机能暴露 | P4 清单交给维护者；本轮交付只承诺 JS 层全绿 |

## 五、回滚

```powershell
git -C "<repo>" checkout -- app/package.json app/package-lock.json app/jest.config.js
npm.cmd --prefix "<repo>\app" install
```

回滚后重跑 `typecheck` / `rulers` / `test:ci` 确认回到基线。

## 六、验收标准

- [x] `expo` 与全部 `expo-*` 处于 58.x，`expo-doctor` 无阻塞告警（20/20，见 7.9）
- [x] `typecheck` / `rulers` / `test:ci` 全绿（2026-12-07：typecheck 0、rulers 0、test:ci 209 套 / 2161 条，见 7.10）
- [ ] `npm audit --omit=dev` = 0 —— **root 未达标**（6 moderate，全部来自同一条 glob advisory；已登记为待处理风险，见 7.8 与 `依赖overrides维护清单.md` 第七节）
- [x] `npm run check:overrides` 已复查，**无失效覆盖**（原 2 条已删，见 7.10）、无未记录的跨破坏性版本
- [ ] P4 原生层清单由维护者跑完（或明确记录为未验证）—— **本机无法执行，仍未验证**

## 七、实际执行记录（2026-12-04）

### 7.1 实际落地的版本

| 包 | 57 → 58 |
| --- | --- |
| `expo` | `~57.0.26` → `~58.1.1` |
| `expo-router` | `~57.0.24` → `~58.0.34` |
| `react` / `react-dom` | `19.2.3` → `19.3.0` |
| `react-native` | `0.86.3` → `0.88.1` |
| `react-native-gesture-handler` | `~2.32.0` → `~3.3.0` |
| `react-native-screens` | `~4.26.0` → `~4.30.1` |
| `react-native-reanimated` | `4.5.1` → `4.7.1` |
| `react-native-worklets` | `0.10.1` → `0.13.0` |
| `react-native-safe-area-context` | `~5.7.0` → `~5.11.1` |
| `react-native-webview` | `13.16.1` → `14.0.1` |
| `react-native-pager-view` | `8.0.2` → `9.0.7` |
| `react-native-svg` | `15.15.4` → `15.16.0` |
| `@shopify/flash-list` | `2.0.2` → `~2.3.2` |
| `@react-native-community/datetimepicker` | `9.1.0` → `9.2.1` |
| `expo-notifications` | `~57.0.22` → `~58.1.11` |
| 其余 `expo-*` | 全部 57.x → 58.x（由 `expo install --fix` 给出） |
| `heroui-native` | `1.0.10` → **`1.1.1`**（见 7.2 第 3 条） |
| devDeps | `jest ~29.7.0`→`~30.5.2`、`jest-expo ~57.0.5`→`~58.0.16`、`babel-preset-expo ^57.0.13`→`~58.0.0`、`eslint-config-expo ^57.0.2`→`~58.0.4`、`@types/jest ^29.5.14`→`30.0.0`、`@types/react ~19.2.2`→`~19.3.0`、`react-test-renderer 19.2.3`→`19.3.0` |
| `uniwind` | **保持 `1.12.0`**（peer 为 `react-native >=0.81.0`，兼容 0.88） |

### 7.2 踩到的三个坑

1. **Expo CLI 入口变了**：SDK 58 里 `node_modules/expo/bin/cli.js` 不存在，`bin` 字段是 `bin/cli`（无扩展名）。脚本里写死 `bin/cli.js` 会 `MODULE_NOT_FOUND`。
2. **旧树 + 旧锁文件会报出误导性 ERESOLVE**：第一次不带 `--legacy-peer-deps` 安装时，npm 报「Conflicting peer dependency: `expo-symbols@58.0.5`」，而它其实是 `expo-router@58` 的**可选** peer —— 真实原因是 `node_modules` 与锁文件还停在 57，npm 就地更新时解析混乱。先用 `--legacy-peer-deps` 把树整体对齐后，这条假冲突消失，**真实冲突才暴露出来**。
3. **真实冲突：`heroui-native@1.0.10` 与 gesture-handler 3.x 不兼容**
   它声明 `peer react-native-gesture-handler@"^2.28.0"`，而 SDK 58 要求 `~3.3.0`。
   处理：升到 **`heroui-native@1.1.1`**（peer 为 `^2.28.0 || ^3.0.0`）。它新增的 `@lodev09/react-native-true-sheet ^4.1.0` 是**可选** peer（`peerDependenciesMeta.optional = true`），不会强制引入新的原生依赖。

### 7.3 `expo install --fix` 的一个限制

`--fix` 会把 `dependencies` 全部写好，但**在 npm ERESOLVE 失败时不会写 `devDependencies`**。本轮是按它打印的「expected version」清单手工补齐 devDeps 的（`@types/jest` / `@types/react` / `babel-preset-expo` / `eslint-config-expo` / `jest` / `jest-expo`），并把 `react-test-renderer` 同步到 `19.3.0`（必须与 `react` 同版本）。
以后升级 SDK 时如果看到 devDeps 没动，先看 `--fix` 输出里的 expected version 列表。

### 7.4 类型修复（typecheck 从 27 条错误到 0）

全部是**类型层面**的适配，运行时行为未改：

| 类别 | 文件 | 修法 |
| --- | --- | --- |
| `ScrollView` / `View` 的 ref | `TopTabStrip.tsx`、`TimetableScreen.tsx`、`SquareHome.tsx`、`WorkspaceScreen.tsx`、`CampusScreens.tsx`、`ErrorSummary.tsx` | RN 0.88 把这些组件改成带 `ref` 的函数组件，`useRef<ScrollView>` 拿到的是**组件函数**而不是实例（`.scrollTo` 不存在、ref 也不匹配）→ 改用 `React.useRef<React.ComponentRef<typeof ScrollView>>(null)` |
| 字段 ref 注册 | `FormField.tsx`、`Form.tsx` | `onRegisterRef` / `registerFieldRef` / `refs` Map 的节点类型从 `View` 改成 `React.ComponentRef<typeof View>` |
| `WebView` props 塌成 `never` | `SchoolSystemWebView.tsx` | 库缺陷（见 7.5）→ 用**实例化表达式** `const WebView = WebViewComponent<object>`，ref 用 `InstanceType<typeof WebView>` |
| `expo-notifications` 内容类型 | `notification-native-client.test.ts` | `NotificationContentAndroid` 新增必填 `threadIdentifier` → 夹具补 `threadIdentifier: null` |
| `usePreventRemove` 回调 | `p2y-e01-import-navigation.test.tsx`（3 处） | SDK 58 起 callback 变**可选**、事件对象新增 `repeat: () => void` → `lastGuard()[1]?.({ …, repeat: () => undefined })` |
| `Linking.openURL` 返回值 | `p3a-y-integration.test.tsx`、`p3w1-school-webview-cert.test.tsx` | RN 0.88 起返回 `Promise<void>` → `mockResolvedValue(true)` 改 `mockResolvedValue(undefined)` |
| `ScrollView.prototype.scrollTo` 参数 | `p3a5-square-integration.test.tsx` | 参数被推成 `object` → 取值处显式断言成 `{ x?: number } \| undefined` |

### 7.5 `react-native-webview@14.0.1` 的类型声明缺陷（未修，绕开）

`node_modules/react-native-webview/index.d.ts`：

```ts
declare class WebView<P = undefined> extends Component<WebViewProps & P> { … }
```

默认泛型是 `undefined`，`WebViewProps & undefined` 会塌成 `never` → JSX 上**每个 prop 都报「not assignable to never」**。
npm 上最新版就是 14.0.1，**没有修复补丁**；包内 `lib/WebView.d.ts` 的声明是 `React.FunctionComponent<WebViewProps>`（正确），但 `package.json` 的 `typings` 指向 `index.d.ts`，TS 用的是错的那份。

本仓库的做法：只改类型、不改运行时 ——

```tsx
import WebViewComponent, { … } from 'react-native-webview';
const WebView = WebViewComponent<object>;      // 实例化表达式：P 固定成 object
const webRef = React.useRef<InstanceType<typeof WebView>>(null);
```

升级 webview 时要复查这段：如果上游把默认泛型改回 `{}`，这段可以删掉。

### 7.6 Jest 接线：SDK 58 下三处必须改

SDK 58 把 `react-native-worklets` 从 `0.10.1` 升到 `0.13.0`，**Jest 侧是本轮最费劲的一段**。
最终改动落在三个文件：

| 文件 | 改动 | 为什么 |
| --- | --- | --- |
| `app/jest/resolver.js` | 从「自己剥 worklets 的 `.native.*`」改成**串接 `react-native-reanimated/jest/resolver`**，并把 `@react-native/jest-preset/jest/resolver` 作为底层 `defaultResolver` 喂给它 | worklets 0.13 的 web 变体**成片抛错**，逐个补是打地鼠；官方 resolver 只对一份精选名单在 reanimated 内部剥 native |
| `app/jest.setup.js` | ① `jest.mock('react-native-worklets', …)` 只把 **15 个「web 才抛错」的入口**换成官方 `src/mock.ts` 的实现（`runOnUISync` 例外，按 native 语义透传参数）；② `require('react-native-gesture-handler/jestSetup')` | ① 保留真实 worklets（reanimated 非名单模块依赖它）；② GH 3.x 在模块顶层装 UI runtime 绑定，Jest 里没有那个原生方法 |
| `app/jest.config.js` | `transformIgnorePatterns` 例外名单追加 `@shopify/flash-list` | 2.3.2 只发 ESM，CJS require 会 `Unexpected token 'export'` |

**串接时的一个坑**：两个官方 resolver 都是直接调 `options.defaultResolver`，所以必须**先捕获** jest 自己的
`options.defaultResolver` 再包一层 —— 否则 RN 解析器会拿到被我们替换过的 `defaultResolver`，自己调自己 → 无限递归。

**`react-native-worklets` 的 15 个抛错入口**（升级 worklets 后要复查这份名单）：

- `runtimes.ts`：`createWorkletRuntime` / `runOnRuntime` / `scheduleOnRuntime` / `scheduleOnRuntimeWithId` /
  `runOnRuntimeSync` / `runOnRuntimeSyncWithId` / `runOnRuntimeAsync` / `runOnRuntimeAsyncWithId` /
  `getUIRuntimeHolder` / `getUISchedulerHolder`
- `threads.ts`：`runOnUISync` / `executeOnUIRuntimeSync` / `getCurrentThreadId`
- `memory/`：`createShareable` / `createSynchronizable`

`jest.setup.js` 里对每个名字都做了 `typeof officialMock[name] !== 'function'` 的断言 —— 升级后官方 mock
若少了某个名字会**直接抛错提醒复核**，而不是悄悄拿到 `undefined`。

**为什么 `runOnUISync` 不照搬官方 mock**：官方 `src/mock.ts` 里它是 `(cb) => cb()`，**会丢掉参数**；
native 实现是 `runOnUISync(worklet, ...args)` 透传并返回结果（reanimated `mutables.native.ts` 就是带参调用
`runOnUISync(fn, svArg)`，丢参会让 `sv` 变成 `undefined`）。

**⚠️ `react-native-gesture-handler` 这个坑特别隐蔽**：它的 `installUIRuntimeBindings` 是在**微任务**里执行的，
时机在**测试跑完之后** → 表现为「测试全部通过，但 suite 仍然 `failed to run`」。
以后看到「用例全绿但 suite 失败」，优先怀疑这类**模块顶层注册的异步副作用**。

**已验证不可行 / 本轮未采用的路（别重试）**：

1. ❌ **把 reanimated 也整体剥掉 `.native.*`**（已实测）→ reanimated 的 web 变体会 require
   `react-native-web/dist/cjs/exports/StyleSheet/compiler/createReactDOMStyle.js`
   （来自 `ReanimatedModule/js-reanimated/webUtils.ts`），而本项目没装 `react-native-web`。
   官方名单里**没有** `ReanimatedModule`，所以按名单剥就不会碰到它。
2. ❌ **只剥 worklets + 手工补抛错入口**（已实测）→ 补完 `runOnUISync` 还会撞上 `createSynchronizable`，
   再往后是 `getUIRuntimeHolder`…… web 变体一共 15 处。
3. ⚠️ **整体 mock worklets**（本轮未采用）→ 会把 `makeShareable` / `createSerializable` 等一并换成恒等函数，
   而 reanimated 的非名单模块依赖真实序列化与调度；所以只替换那 15 个抛错入口，其余保持 `requireActual`。
   （注：`react-native-worklets/mock` 这个子路径**不存在** —— 包根没有 `mock.js`，也没有 `exports` 映射，
   官方 mock 实际在 `src/mock.ts`。）

### 7.7 flash-list 2.3.2 修掉「零布局误触发触底」→ `TC-P1-09-5A` 改为源码级

**现象**：`p1-09-list-skeleton.test.tsx` 里「可以追加时会回调」失败（`onEndReached` 收到 0 次调用），
而同组另一条「到底时即便触发也不回调」照常通过。

**根因：不是应用回归。** flash-list 2.3.2 在 `recyclerview/hooks/useBoundDetection.ts` 里加了这段：

> Skip bound detection if the window has no measurable size. This can happen when the list is mounted
> off-screen … and all measurements come back as 0, which would **incorrectly trigger
> onEndReached/onStartReached**.

Jest 里没有真实布局 → `visibleLength === 0` → 触底检测被**整体跳过**。
而旧用例正是靠 2.0.2 的这个**误触发**来驱动 `ListScreen` 的守卫（`if (canAutoAppend(pagination)) onEndReached();`）。

**想在测试里手动触发也做不到**：RNTL 14 已移除 `UNSAFE_getByType`（`TestInstance.type` 只是 host 字符串，
`TestInstance` 只有 `queryAll(predicate)` / `unstable_fiber`），拿不到 `FlashList` 这个**复合组件**的 `onEndReached` prop。

**处理**：按本文件 7A「onScroll 通路」的既有口径，把这条链拆成两段验 ——

1. `canAutoAppend` 的行为：1A 已按行为覆盖四种情形（到底 / 正在追加 / 正在刷新 / 上次失败）；
2. 组件是否把 `onEndReached` **经过 `canAutoAppend` 挡一层**再转发：本组改为**源码级断言**，
   并补一条反向守卫「⛔ 不把 `onEndReached` 原样透传给 FlashList」。

**验证**：该套件 38 条全绿。

⚠️ **覆盖度取舍（要记在账上）**：触底回调的**运行时链路**在 Jest 里已经无法做行为级验证，
现在只靠「源码级断言 + `canAutoAppend` 纯函数行为」两段兜底，真实滚动触底必须由 **P4 真机冒烟**确认。

### 7.8 overrides 复查结果（SDK 58 之后）

`node tools/check-overrides.js` 对比 2026-12-04（SDK 57）：

| 指标 | SDK 57 | SDK 58 |
| --- | --- | --- |
| 覆盖规则总数 | 16 | 16 |
| 强制覆盖的依赖边 | 25（跨破坏性 22） | **19（跨破坏性 16）** |
| 未管到任何边的覆盖 | 0 | **2** |
| audit 合计（3 工程） | 0 | **6（moderate 6，全部在 root）** |

两个新情况，**都不是 SDK 升级本身造成的**：

**① app 有 2 条覆盖已彻底失效**：`uuid ^11.1.1` 与 `decode-uri-component ^0.5.1`。
已用 `app/package-lock.json` 实测核实：这两个包在 SDK 58 的 app 依赖树里
**一个副本都没有、也没有任何包声明依赖它们**（installed copies = 0 / declared dependents = 0）。

→ 连带 `app/jest.config.js` 里两处也成了**死配置**：

- `transformIgnorePatterns` 例外名单里的 `decode-uri-component`
- `moduleNameMapper` 的 `'^uuid$'` → `<rootDir>/node_modules/uuid/dist/cjs-browser/index.js`

⚠️ 后者更危险：它现在**指向一个不存在的路径**。将来 app 里只要有人 `require('uuid')`，
就会被这条映射指到不存在的文件而报错（而不是正常向上解析到仓库根的 uuid）。

**② root 出现 6 条 moderate（新披露的 advisory，本轮没有改过 root 依赖）**：

`glob <=14.0.5` —— [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)
「Absolute `ignore` pattern silently bypassed when `root`/`cwd` path contains braces」。

传入链：`exceljs`（**生产依赖** `^4.4.0`）→ `archiver` → `archiver-utils` / `zip-stream` → `glob`，
以及 `fstream` → `rimraf` → `glob`。

root 的 `overrides` 里**没有** `glob`（app 有 `glob ^14.0.6`，所以 app 是 0）。

⚠️ **不能简单照抄 app 的做法**：`archiver-utils` / 老 `rimraf` 走的是 glob v7 的 `glob.sync` API，
强推 glob 14 属于**跨破坏性版本覆盖**，可能让 Excel 导出在运行时炸；
而 `npm audit fix --force` 给的方案是把 `exceljs` 降到 `0.3.0`（破坏性）。
→ **需要单独决策**；§六 验收标准里「`npm audit --omit=dev` = 0」这一条**当前 root 未达标**。

### 7.9 验证结果汇总（2026-12-05）

| 项目 | 结果 |
| --- | --- |
| `npm run typecheck` | ✅ 0 错误 |
| `npm run rulers` | ✅ 34/34 textSafe 令牌达标 |
| `npx expo-doctor` | ✅ **20/20 checks passed, No issues detected** |
| `npm run test:ci` | ⚠️ 见下 |
| `node tools/check-overrides.js` | ⚠️ 退出码 0，但有 2 条失效覆盖 + root audit 6 moderate（见 7.8） |

`test:ci` 的**唯一**失败来源是 4 条**「钉版本守卫」测试**，它们是[App 设计宪法](../../design/authority/App设计宪法.md)
§3.1 / §3.2 的可执行形式，而宪法 §3.2 原文是「**锁 SDK 57 起步；SDK 58 升级列为独立、非阻塞的后续任务**」：

| 套件 | 断言 | 现状 |
| --- | --- | --- |
| `p0-01-scaffold.test.ts` | `expo` = `57.0.26` / `react-native` = `0.86.3` / `react` = `19.2.3` | 已升到 58.1.1 / 0.88.1 / 19.3.0 |
| `p0-01-scaffold.test.ts` | `expo-router` 匹配 `/^57\./`（用例名直接写「⛔ 不等 58」） | 已升到 58.0.34 |
| `p0-01-scaffold.test.ts` | `react-native-webview` = `13.16.1` | 已升到 14.0.1 |
| `p2x-treehole-heroui-spike.test.ts` | `heroui-native` = `1.0.10` | 已升到 1.1.1（gesture-handler 3.x 的 peer 硬要求，见 7.2 第 3 条） |

→ 要让 `test:ci` 全绿，就必须**修订宪法 §3.1 / §3.2**（并同步 §9.9 里引用的 SDK 57 pin 快照）。
这是**所有者裁决**，不是实现细节 —— 待确认后再动。

### 7.10 收尾执行记录（2026-12-07，所有者拍板后实施）

**① 宪法修订（v1.6）** —— `docs/app/constitution/App设计宪法.md`

- §3.1 基线：SDK 57 三元组 → **SDK 58**（`expo@~58.1.1` + RN `0.88.1` + React `19.3.0`），依据 `bundledNativeModules.json` 实测；Node 要求按 `expo@58.1.1` 的 `engines` 写成 `>=22.13`。
- §3.2：原「锁 57 起步、58 列为后续任务」的裁决**作废**，改写为「SDK 58 升级已执行」+ 升级后门禁事实记录。
- §9.9 钉版快照：按 SDK 58 实测重写（reanimated 4.7.1 / worklets 0.13.0 / gesture-handler `~3.3.0` / screens `~4.30.1` / safe-area-context `~5.11.1` / flash-list `~2.3.2` / svg 15.16.0 / webview 14.0.1），并保留 57 的旧值作对照。
- 新增 **§3.2.1 待复核清单**：把仍以 SDK 57 实测为依据的表述全部登记（原生 Tab 入口、默认 targetSdkVersion、`expo-symbols` 的 `platforms`、对 `react-native-webview@13.16.1` 的核实结论等），**本轮一律不改写** —— 无实测就改写是宪法明令禁止的。
- 头部版本 → v1.6，批准记录追加一行。

**② 4 条钉版守卫同步**（`p0-01-scaffold.test.ts` ×3、`p2x-treehole-heroui-spike.test.ts` ×1）

→ `npm run test:ci` 从「4 条红」变成 **209 套件 / 2161 条全绿**（另 2 套件 skipped）。

**③ 失效覆盖与死映射清理**

- 删 `app/package.json` 的 `uuid ^11.1.1` 与 `decode-uri-component ^0.5.1`（7.8 判定已彻底失效）；
- 删 `app/jest.config.js` 的 `^uuid$` 映射（**它指向一个不存在的路径**，7.8 已标为更危险）与 `transformIgnorePatterns` 里的 `decode-uri-component` 例外；
- `npm run check:overrides` 复查：覆盖规则 16 → **14**、失效 **0** 条；`依赖overrides维护清单.md` 同步更新，并新增第七节登记 root 的 glob advisory 处置。
- `app/package-lock.json` 与 `node_modules` 本来就不含这两个包 → **不需要重新 `npm install`**。

**④ 后端门禁修复（与 SDK 无关，是 2026-12-04 依赖清零那一轮的连带）**

- 现象：CI「后端 CommonJS 路由与加载门禁」红，`__tests__/routes` 下 **18 个套件无法启动**。
- 根因：`sanitize-html@2.18.2` 依赖的 `htmlparser2@12` 等 7 个包**只发 ESM**；生产 `require(esm)` 在 Node ≥ 22.12 可用（所以 `check:server-load` 是绿的），但 **Jest 的 `require(ESM)` 需要 Node ≥ 24.9**（CI 报错原文即如此）。
- 修法：`.github/workflows/app-rulers-and-tests.yml` 的 `backend-route-gate` job `node-version: '22'` → **`'24'`**，并在 workflow 里写明原因。
- ⛔ **已实测并放弃的路（别重试）**：给这 7 个包加 babel 转译（新增 `babel.config.js` + 放宽 `transformIgnorePatterns`）—— 不带 `--experimental-vm-modules` 时能跑通，但根 `test` 脚本**带**该参数，Jest 会把它们当 ESM 加载，转成 CJS 反而报 `exports is not defined`。该方案已完全撤销。
- 验证（Node 26，CI 原样命令）：`npm run check:routes-cjs` ✅ / `npm run check:server-load` ✅ / `npm test -- --runInBand __tests__/routes` → **31 套件 / 601 条全绿**。

**⑤ 仍未做 / 待拍板**

- root 的 glob advisory：登记为待处理风险（后端门禁恢复前不做跨破坏性覆盖）；
- P4 原生层（prebuild + 真机冒烟）：本机无法执行；
- SDK 58 已提供稳定的 `expo-router/native-tabs`，app 仍在 `unstable-native-tabs`：是否切换属**导航壳改动**，须拍板 + 真机复核；
- 提交/推送去向：见 §P5（是否推入 PR #193 由维护者决定）。
