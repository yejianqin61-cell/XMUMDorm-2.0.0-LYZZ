# App 依赖准入登记（Phase 0–2）

**日期**：2026-10-31　**版本**：v1.7
**性质**：**evaluation 层**（判定记录）。承接 [生产开发计划 §Phase 0](../archive/app/task/phase-0/P0-01-工程脚手架与依赖准入.md) 与 **P0-11**。
**判据来源**：App 设计宪法 **3.4**（准入五项）· **9.13**（最后发布时间必须读**该版本自己的时间戳**，⛔ 不用 `time.modified`）· **11.4**（含原生代码的变更**必须重建**，不能 OTA）· **9.11**（⛔ 自带调色板/样式引擎不得作基座）· **16.2**（⛔ 不得引入第二套图标库）

> **采集方式（可复现）**：版本取自 `app/node_modules/<pkg>/package.json`；发布时间取自 `https://registry.npmjs.org/<pkg>` 的 `time[<该版本>]`；原生代码判定＝包内是否存在 `android/` / `ios/` / `cpp/` / `*.podspec` / `build.gradle*`（脚本：`.scratch/collect-deps.js`，采集于 2026-10-02）。

---

## 1. 直接依赖准入表

**OTA 影响**一列的判读规则（宪法 11.4）：**含原生代码 = 有** → 该依赖的任何变更**必须重建**并走审核；**无** → 纯 JS/资源，可走 OTA。

| 包 | 版本 | 许可证 | 含原生代码 | OTA 影响 | 该版本发布时间 | 是否强加视觉身份 |
|---|---|---|---|---|---|---|
| `expo` | 57.0.26 | MIT | **有**（android/ ios/ podspec） | 有 | 2026-09-29 | 否 |
| `expo-constants` | 57.0.20 | MIT | **有** | 有 | 2026-09-29 | 否 |
| `expo-font` | 57.0.4 | MIT | **有** | 有 | 2026-09-11 | 否（**注意**：本项目只用系统字体，见宪法 2.5；它是 `expo-symbols` 的 peer，不是用来加载自定义字体） |
| `expo-linking` | 57.0.11 | MIT | **有** | 有 | 2026-09-24 | 否 |
| `expo-localization` | 57.0.2 | MIT | **有** | 有 | 2026-09-11 | 否 |
| `expo-notifications` | 57.0.22 | MIT | **有**（android/ ios/） | 有 | 2026-09-11 | 否（系统通知权限、渠道与设置跳转的 SDK 57 宿主；真机能力不等同于 Expo Go） |
| `expo-router` | 57.0.24 | MIT | **有** | 有 | 2026-09-29 | 否 |
| `expo-secure-store` | 57.0.4 | MIT | **有** | 有 | 2026-09-11 | 否 |
| `expo-status-bar` | 57.0.1 | MIT | **有**（android/） | 有 | 2026-07-15 | 否 |
| `expo-symbols` | 57.0.3 | MIT | **有**（android/ ios/） | 有 | 2026-09-11 | 否（提供**平台原生**图标，即宪法第 16 条第 2 层） |
| `expo-system-ui` | 57.0.4 | MIT | **有**（android/ ios/） | 有 | 2026-09-11 | 否（**补齐登记**：Phase 0 为解决 `prebuild` 的 `userInterfaceStyle` 警告而安装，当时漏登；由 P1-02 的准入门禁测出来） |
| `expo-file-system` | **~57.0.7** | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-09-11 | 否（Phase 5 管理员报名名单 XLSX 导出：只把服务端 Blob 写入本地 Documents，不生成或改写名单） |
| `expo-sharing` | **~57.0.22** | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-09-24 | 否（Phase 5 XLSX 使用系统分享面板；Android 指定 XLSX MIME，iOS 指定 UTI；分享宿主不可用即失败，不伪报成功） |
| `react-native-view-shot` | **6.1.1** | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-10-07 | 否（2026-12-25 万能墙「保存图片 / 分享图片」：把屏幕上的文字图截成 PNG。Expo SDK 58 推荐版本） |
| `expo-image-manipulator` | **~58.0.16** | MIT | **有**（android/ ios/） | **有**（变更须重建） | Expo SDK 58 | 否（2026-12-25 iOS 应用内图库：把相册里的 HEIC 转成 JPEG 再上传） |
| `expo-audio` | **~58.0.12** | MIT | **有**（android/ ios/） | **有**（变更须重建） | Expo SDK 58 | 否（2026-12-25 马来语发音：播放网页同一套 mp3。插件已关闭麦克风权限，`RECORD_AUDIO` 列入 blockedPermissions） |
| `expo-image` | **~57.0.5** | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-09-11 | 否（宪法 **9.9 第①层采用清单**里点名的图片加载器，⛔ 不重造）。P1-04 的 `A07 Avatar` 是它的首个消费者；`npx expo install` 同时往 `app.json` 的 `plugins` 里加了 `expo-image` |
| `expo-web-browser` | ~58.1.0 | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-11-17 | 否（issue 178：指南外链在应用内浏览器打开；界面由系统浏览器绘制） |
| `expo-glass-effect` | ~58.0.6 | MIT | **有**（仅 ios/） | **有**（变更须重建） | 2026-11-26 | 否（iOS 系统液态玻璃，只许 `*.ios.tsx` 引用；原本就随 expo-router 安装，这里改为直接声明） |
| `expo-clipboard` | ~58.0.4 | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-12-24 | 否（issue 234：复制匹配对象的联系方式；线框 DT-02） |
| 资源：Figtree 字体（`app/assets/fonts/`） | 常规、粗体 | SIL OFL 1.1 | 经 `expo-font` 插件编进原生包 | **有**（换字体须重建） | 2026-12-24 | 否（所有者选定样板 C） |
| `expo-asset` | **~57.0.18** | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-09-18 | 否（**补齐登记**：P1-14 的用例触发 `expo-router` 的 `Tabs` 路径时崩在 `Cannot find module 'expo-asset' from expo-font/build/FontLoader.js` —— `expo-font` **顶层** `import { Asset } from 'expo-asset'`，却既没把它写进 `dependencies` 也没写进 `peerDependencies`。P0-01 的用例已经要求"`expo-font` 必须直接安装（否则非 Expo Go 构建可能崩）"，**同一条理由适用于它这个运行时依赖**） |
| `expo-media-library` | **~57.0.5** | MIT | **有**（android/ ios/） | **有**（变更须重建） | 2026-09-11 | 否（阶段A 接丙的图片保存：用 `expo-media-library/legacy` 的 `saveToLibraryAsync` 写入相册；只申请「仅保存」权限 `writeOnly` + 空 granularPermissions，⛔ 不请求图片/视频读取；`isAccessMediaLocationEnabled:false`。真实相册写入需设备证据，自动用例只能到适配器层） |
| `lucide-react-native` | 1.52.0 | **ISC ＋ 部分 MIT**（Feather 派生图标 © Cole Bemis；`npm view` 只报 ISC，**不完整**，宪法 16.5-3） | **无**（实测 0 原生文件） | **无** → 可 OTA | 2026-10-04 | 否（但它是**我们选定的**第 1 层图标体系，见 16.1） |
| `react` | 19.2.3 | MIT | 无 | 无 | 2025-12-11 | 否 |
| `react-dom` | 19.2.3 | MIT | 无 | 无 | 2025-12-11 | 否（仅 Web/工具链需要；本项目双端为原生） |
| `react-native` | 0.86.3 | MIT | **有** | 有 | 2026-08-24 | 否 |
| `react-native-pager-view` | **8.0.2** | MIT | **有**（android/ ios/ `react-native-pager-view.podspec`） | **有**（变更须重建） | 2026-05-20 | 否（只提供分页容器与横滑手势，视觉样式全部由我们传入）。**版本由 Expo SDK 57 的 `bundledNativeModules.json` 钉死**（`npx expo install` 对齐）。用途：Phase 3「我的」四个内容 Tab 的横滑切换（C-05 拍板 / R-M4） |
| `react-native-safe-area-context` | 5.7.0 | MIT | **有**（android/ ios/ cpp/） | 有 | 2026-02-24 | 否（**宪法第 17 条的指定实现**，我们不用 RN 内置 `SafeAreaView`） |
| `react-native-reanimated` | **4.5.1** | MIT | **有** | 有 | 2026-07-02 | 否（`expo-router` 的依赖；**版本曾被 npm 拉到 4.7.1，已钉回**，见 §3 问题 6） |
| `react-native-worklets` | **0.10.1** | MIT | **有** | 有 | 2026-07-01 | 否（reanimated 的运行时；**曾被拉到 0.13.0 与 `expo-modules-core` 的 peer 上界冲突**，见 §3 问题 6） |
| `react-native-screens` | 4.26.2 | MIT | **有**（android/ ios/ cpp/） | 有 | 2026-07-16 | 否（原生容器地基，宪法 4.3） |
| `react-native-svg` | 15.15.4 | MIT | **有** | 有 | 2026-03-18 | 否（`lucide-react-native` 的 peer） |
| `react-native-webview` | **13.16.1** | MIT | **有**（android/ ios/ podspec） | **有** | 2026-02-27 | 否（R3 内嵌校方系统的载体；**版本由 Expo SDK 57 的 `bundledNativeModules.json` 钉死**） |

另：`app/src/components/ui/BrandIcons.tsx` 内嵌了 9 个 Phosphor Icons（duotone，MIT）路径，只用于功能入口，**不是依赖**（所有者 2026-12-25 选定）。

**Phase 1 第二批（P1-02：依赖准入与数据层，采集于 2026-10-02）**

| 包 | 版本 | 许可证 | 含原生代码 | OTA 影响 | 该版本发布时间 | 是否强加视觉身份 |
|---|---|---|---|---|---|---|
| `@tanstack/react-query` | **5.96.2** | MIT | **无**（实测 0 原生文件） | **无** → 可 OTA | 2026-04-03 | 否（**版本刻意与 Web 的 lock 对齐**，见 §3 问题 9） |
| `@shopify/flash-list` | **2.0.2** | MIT | **无**（实测 0 原生文件） | **无** → 可 OTA | 2025-08-05 | 否（渲染样式全部由我们传入）。**版本由 SDK 57 的 `bundledNativeModules.json` 钉死**；宪法 9.9 的"列表虚拟化二者择一"选它（另一候选 `LegendList` 不在 SDK 钉版表里） |
| `@react-native-async-storage/async-storage` | **2.2.0** | MIT | **有**（android/ ios/ `RNCAsyncStorage.podspec`） | **有**（变更须重建） | 2025-06-05 | 否（只做落盘）。⛔ **凭据禁止入内**（宪法 4.1.2-2），由 `app/src/shared/storage.ts` 的护栏 + 单测守着 |
| `@react-native-community/netinfo` | **12.0.1** | MIT | **有**（android/ ios/ `react-native-netinfo.podspec`） | **有** | 2026-02-14 | 否（只提供连通性布尔，用来驱动 TanStack 的 `onlineManager`）。**版本由 SDK 57 钉死** |
| `@ronradtke/react-native-markdown-display` | **9.0.3** | MIT | **无**（实测 0 原生文件） | **无** → 可 OTA | 2026-06-29 | 否（样式全由 props 传入）；⚠️ **必须显式覆盖它的默认主题**，否则等于引入第二套排版（宪法 1.4 / 2.5）。选它而非原版 `react-native-markdown-display@7.0.2`（后者 2023-12-11 起停更） |

**阶段 5（A2-01 启动链路，采集于 2026-10-30）**

| 包 | 版本 | 许可证 | 含原生代码 | OTA 影响 | 该版本发布时间 | 是否强加视觉身份 |
|---|---|---|---|---|---|---|
| `expo-splash-screen` | **~57.0.10** | MIT | **有**（android/ ios/ `ExpoSplashScreen.podspec`） | **有**（变更须重建） | 2026-10-12 | 否（只做原生启动画面：底色 + 启动图；⛔ 不介入首屏视觉，首屏由 `SessionSplash` 与页面自己决定）。**版本由 SDK 57 的 `bundledNativeModules.json` 钉死**；启动底色取自 `bg-canvas` 令牌（亮 `#f7f8fa` / 暗 `#12141a`），启动图用 `assets/android-icon-foreground.png`；见[阶段5 证据清单](../archive/app_stage2/test/角色甲-公共壳与消息/阶段5-证据清单.md) |

### 1.2 开发依赖（不进 App 包）

| 包 | 版本 | 许可证 | 含原生代码 | 该版本发布时间 | 用途 |
|---|---|---|---|---|---|
| `@testing-library/react-native` | 14.0.1 | MIT | 无 | 2026-06-23 | 组件渲染测 |
| `@types/jest` | 29.5.14 | MIT | 无 | 2024-10-23 | 类型 |
| `@types/node` | 26.6.4 | MIT | 无 | 2026-10-01 | 类型（测试里读文件） |
| `@types/react` | 19.2.18 | MIT | 无 | 2026-07-30 | 类型 |
| `babel-preset-expo` | **57.0.13** | MIT | 无 | 2026-09-24 | **必须显式安装**（SDK 57 模板不含它；jest-expo 需要一个可解析的 babel 配置，见 §3 问题 1） |
| `jest` | 29.7.0 | MIT | 无 | **2023-09-12** | 测试运行器（版本由 `jest-expo@57.0.5` 的 peer 决定；⚠️ 早于仓库根 Web/后端的 Jest 30，**两套并存是刻意的**：App 必须跟 `jest-expo` 走） |
| `jest-expo` | 57.0.5 | MIT | **有** | 2026-08-26 | App 测试 preset |
| `react-test-renderer` | 19.2.3 | MIT | 无 | 2025-12-11 | RNTL 的 peer；**必须与 `react` 同版本**（⛔ 装 `*` 会拉到 19.3 与 react 19.2.3 冲突） |
| `typescript` | 6.0.3 | Apache-2.0 | 无 | 2026-04-16 | 类型检查（SDK 模板钉版，⛔ 不用 npm latest） |

---

## 2. ⛔ 明确未引入的依赖（准入被拒，留档以免后人重复讨论）

| 包 | 拒绝理由 | 依据 |
|---|---|---|
| `react-native-paper` | 自带完整 M3 调色板与字阶（实测 1072 处色值 / 99 处 `fontSize` 字面量） | 宪法 9.11-1 |
| `tamagui` / `react-native-ui-lib` / `@ui-kitten/components` / `react-native-magnus` / `react-native-elements` / `@rneui/themed` | 同上（第③层 UI kit 不作基座） | 宪法 9.11-1 |
| `nativewind` / `@shopify/restyle` / `react-native-unistyles` | 样式引擎；本项目的问题是"没有唯一令牌源"，不是"样式写得麻烦" | 宪法 9.11-2 |
| `expo-linear-gradient` / `react-native-linear-gradient` | ⛔ 渐变背景是红线 | 宪法 1.3.5 |
| `@expo/vector-icons` / `react-native-vector-icons` | ⛔ 不得为单个图标引入第二套图标库 | 宪法 16.2-2 |
| `react-native-bottom-tabs` / `@bottom-tabs/react-navigation` | **Plan B**：仅当 R2 在真机上判定 (a) `unstable-native-tabs` 不可用时才引入（见 [P0-05 §4.8](../archive/app/task/phase-0/P0-05-五格底栏导航壳.md)）；当前**不引入** | 宪法 4.3 / 生产计划 §6.3 降级 B |
| M3 Dynamic Colors / Material You 动态取色 | 运行期取色 → 对比度无法在构建期算定 | 宪法 9.12 |

---

## 3. 依赖层面踩到并已解决的问题（**留给后人，别再踩**）

| # | 问题 | 现象 | 解法 |
|---|---|---|---|
| 1 | SDK 57 模板**没有 `babel.config.js`**，也不装 `babel-preset-expo` 到顶层 | `npx jest` 直接崩：`SyntaxError: Unexpected token, expected ","` 指向 `@react-native/jest-preset/jest/setup.js` 的 Flow 语法 | 显式装 `babel-preset-expo@57.0.13`（与 `expo/node_modules` 里那份**同版本**）+ 建 `app/babel.config.js` |
| 2 | `react-test-renderer` 用 `*` | npm 拉到 19.3.0，peer 要 `react@^19.3.0` → `ERESOLVE` 装不上 | 钉 `react-test-renderer@19.2.3`（与 `react` 同版本）；同时把 `react-dom` 也钉 19.2.3 |
| 3 | TypeScript 6 弃用 `baseUrl` | `tsc --noEmit` 报 `TS5101` | 去掉 `baseUrl`，`paths` 直接写相对路径 `./src/*` |
| 4 | `@types/jest` / `@types/node` 未被自动纳入 | 测试文件里 `describe`/`expect`/`fs` 全报 `TS2304/TS2591` | tsconfig 显式 `"types": ["jest", "node"]` |
| 5 | `expo-symbols` 的 peer `expo-font` 未装 | `npx expo-doctor` 1/21 失败（"may crash outside of Expo Go"） | `npx expo install expo-font`（**与"只用系统字体"不冲突**：它是 peer 依赖，不是用来加载字体） |
| 6 | **`react-native-reanimated` / `react-native-worklets` 被 npm 拉到超出 SDK 57 钉版** | `npm ls` 报 `react-native-worklets@0.13.0 invalid: "^0.7.4 \|\| … \|\| ^0.10.0" from expo-modules-core`；实际装成 reanimated **4.7.1** / worklets **0.13.0**（宪法 9.9 记的 SDK 57 钉版是 **4.5.1 / 0.10.1**）。`expo-doctor` **没抓到**（它不查传递依赖）——是**渲染测试**把它暴露出来的（worklets 原生模块在 Jest 里加载失败） | `npx expo install react-native-reanimated react-native-worklets` → 回到 4.5.1 / 0.10.1。**教训：`npx expo install` 只保证你点名的包，传递依赖要自己按 `bundledNativeModules.json` 核** |
| 7 | `lucide-react-native` 在 Jest 下解析到 ESM | `SyntaxError: Cannot use import statement outside a module`（指向 `icons/mail`） | `moduleNameMapper` 显式指向包内 CJS 产物 `dist/cjs/icons/*.js` |
| 8 | `react-native-worklets` 的 `.native.ts` 在 Jest 里拿不到 TurboModule | `TypeError: Cannot read properties of undefined (reading 'loadUnpackers')` | `app/jest/resolver.js`：**先做 worklets 的 `.native.*` 剥离，再交给 RN 官方解析器**（worklets 自带的 resolver 会丢掉 RN 解析器，不能直接用） |
| 9 | **`@tanstack/react-query` 的版本在两端漂移**（P1-02） | `npx expo install @tanstack/react-query` 装到 **5.104.1**（当天发布），而 Web 的 lock 解析为 **5.96.2** → 同一份 `shared/query/queryKeys.js` 契约会被**两个版本**解释；这类差异只在行为上显现（缓存/重试语义），排查成本极高 | **把 App 钉到 `5.96.2`**（与 Web 完全一致）：`npx expo install @tanstack/react-query@5.96.2`。**升级时两端一起升** —— 这条对任何"shared 契约 + 宿主各自装包"的组合都适用 |
| 10 | P1-02 引入的两个含原生代码依赖需要 **Jest 官方 mock** | 不 mock 则在 Jest 里加载原生模块失败 | `app/jest.setup.js` 里用**包自带**的 mock（`.../jest/async-storage-mock`、`.../jest/netinfo-mock`）；⚠️ `jest.config.js` 的 `setupFiles` **必须展开 preset 的值**，否则会把 jest-expo 自己的 setup 丢掉 |
| 11 | **`@ronradtke/react-native-markdown-display` 的 `dist/` 带着未编译的 JSX**（P1-08） | `SyntaxError: Unexpected token '<'`，指向 `dist/index.js` 的行内 JSX。Metro 会编它，**Jest 不会**（`node_modules` 默认不进 `transform`） | 在 `jest.config.js` 的 `transformIgnorePatterns` 里给它开例外：**展开 preset 自己的正则、只追加一项**（`…|@ronradtke/react-native-markdown-display))`）。⛔ 不要手写一份完整名单 —— 那会随 `jest-expo` 升级静默过期。**教训：准入时"0 原生文件"只说明能 OTA，不代表测试工具链开箱可用** |
| 12 | **`expo-secure-store` 没有自带 jest mock**（P1-13） | 它的方法全走原生桥，Jest 里直接崩 | ⚠️ 这是**唯一**一个我们自写替身的依赖（实测 `57.0.4` 目录下无任何 `*mock*` 文件）→ 在 `app/jest.setup.js` 里给一个**内存实现**，并写明与原生语义一致的边界（读不到返回 `null`、删不存在的 key 不抛）。将来该包若补上官方 mock，应换回官方的 |

---

## 4. 未闭合项

| # | 项 | 影响 |
|---|---|---|
| 1 | `app/LICENSE` 是 Expo 模板自带的 MIT（© 650 Industries） | 仓库根无 LICENSE；`app/LICENSE` 会被误读为"本 App 由 Expo 授权"。**建议所有者决定**：删除 / 换成项目自己的许可证 / 保留并注明来源（登记为待所有者） |
| 2 | `app/assets/*.png` 仍是模板占位图标（含模板的浅蓝 `adaptiveIcon.backgroundColor`） | 与品牌无关；**启动页与图标属品牌资产**，Phase 3 前替换（不阻塞 Phase 0） |
| 3 | `runtimeVersion` 策略（`fingerprint` vs `appVersion`）**未写进 `eas.json`** | ⚠️ **2026-10-02 复检修正**：`expo-updates` **未安装** → 本项目**没有 OTA 层**，而 `runtimeVersion` 的语义是"构建的**原生层** ↔ **update** 的兼容性" → **当前没有消费者，不阻塞首次构建**。改为"**采纳 OTA 时再定**"（宪法 11.3 的倾向仍是 `fingerprint`） |
| 4 | `jest@29.7.0` 发布于 2023-09-12（明显老旧） | 由 `jest-expo@57.0.5` 的 peer 决定；⛔ 不自行升到 30（会把 `jest-expo` 的 transform 搞坏）。风险：与仓库根 Jest 30 并存的认知成本，已在 §1.2 注明 |

---

## 5. Phase 2 乙 · 已批准的新增依赖

所有者已回答“授权按方案收尾”，依据 [冲突处理方案-乙](../archive/app/task/phase-2/冲突处理方案-乙.md)。原生版本由 SDK57 bundledNativeModules 与版本文档核对；UTC 发布时间取 npm 的对应版本 time 字段。

| 包 | 安装版本 | 许可证 | 原生代码 | OTA影响 | 发布时间UTC | 视觉身份 |
|---|---|---|---|---|---|---|
| `expo-image-picker` | 57.0.20 | MIT，Expo LICENSE | 有 | 必须新原生构建 | 2026-09-24 10:14:14 | 系统相册，无品牌 UI |
| `@react-native-community/datetimepicker` | 9.1.0 | MIT，项目 LICENSE.md | 有 | 必须新原生构建 | 2026-03-17 14:17:07 | 系统日期／时间控件 |
| `eslint` | 9.39.5 | MIT，项目 LICENSE | 无 | 仅开发工具 | 2026-07-10 20:41:47 | 无 UI |
| `eslint-config-expo` | 57.0.2 | MIT，Expo LICENSE | 无 | 仅开发工具 | 2026-08-26 19:58:58 | 无 UI |

相册仅开放图片选择，配置关闭相机和麦克风权限；日期／时间默认24小时，支持取消、确认及清除。Lint 两项列在 devDependencies。本轮不构建、不发布、不改变 OTA 策略。依赖准入不等于 M02 头像上传已实现，TD-60 仍待甲接线。

复现：`npx --no-install expo install --check`；发布时间可用 `npm view <包>@<版本> time --json` 核对。
来源：[SDK57 ImagePicker](https://docs.expo.dev/versions/v57.0.0/sdk/imagepicker/)、[SDK57 DateTimePicker](https://docs.expo.dev/versions/v57.0.0/sdk/date-time-picker/)、[Expo MIT](https://raw.githubusercontent.com/expo/expo/main/LICENSE)、[DateTimePicker MIT](https://raw.githubusercontent.com/react-native-datetimepicker/datetimepicker/master/LICENSE.md)、[ESLint MIT](https://raw.githubusercontent.com/eslint/eslint/main/LICENSE)。

Lint：标准 Expo flat config。当前未启用 React Compiler，refs／set-state-in-effect／globals 的迁移诊断保留为 warning；测试探针的 immutability 同样为 warning。其他 hooks 正确性错误仍阻断。首次完整检查为0 error、217 warning，后续清偿登记 TD-70。

## 5.1 补齐登记：树洞 HeroUI 构建链（2026-10-18，由准入门禁测出来）

**触发**：`p1-02-data-layer` 的"每个 `package.json` 依赖都要在准入登记里有记录"在本轮**红了 7 项** —— 它们都是 2026-10-15 树洞 HeroUI 重构时引入、但**没有登记**的。补齐采集（版本/许可证取 `app/node_modules/<pkg>/package.json`；发布时间取 `npm view <pkg>@<version> time --json` 的该版本时间戳，符合 9.13）：

| 包 | 版本 | 许可证 | 含原生代码 | OTA 影响 | 该版本发布时间 | 是否强加视觉身份 |
|---|---|---|---|---|---|---|
| `expo-blur` | 57.0.3 | MIT | **有**（android/ ios/） | 有 | 2026-09-11T11:31:16Z | 否（**当前 0 消费者**：设计债尺子实测 0 处引用；随 HeroUI 链移除） |
| `heroui-native` | 1.0.10 | **Apache-2.0**（分发需保留 NOTICE） | 无（纯 JS，但依赖 `uniwind` 构建链） | 无（纯 JS → 可 OTA） | 2026-09-21T15:20:31Z | **是，且已停用**：曾作树洞唯一视觉层；**2026-10-18 负责人裁决撤出树洞**（评审 P0：两套视觉体系 / Card 零间距 / 40dp 触控）。现仅剩根 `Provider` 与构建链，**待整包移除**（TODO TD-74） |
| `react-native-gesture-handler` | 2.32.0 | MIT | **有** | 有 | 2026-06-11T12:51:41Z | 否（根布局 `GestureHandlerRootView`；HeroUI 浮层曾使用） |
| `tailwind-merge` | 3.6.0 | MIT | 无 | 无 | 2026-05-10T12:56:43Z | 否（HeroUI/uniwind 构建链的纯 JS 依赖） |
| `tailwind-variants` | 3.2.2 | MIT | 无 | 无 | 2025-11-22T22:46:05Z | 否（同上） |
| `tailwindcss` | 4.3.2 | MIT | 无 | 无 | 2026-06-29T14:30:01Z | 否（同上，构建期） |
| `uniwind` | 1.12.0 | MIT | 无（构建期 + 运行期 JS） | 无 | 2026-09-04T10:15:27Z | ⚠️ **与宪法 9.11-2 冲突**（§2 已把样式引擎列为拒绝项）。它因 HeroUI 基座被引入，不是我们选的样式架构。树洞撤出 HeroUI 后**已无消费点** → 登记为**已知债务**，随 HeroUI 链一并移除 |

**判定**：①许可证全部可接受；②但 `heroui-native` + `uniwind` 的**基座判定不及格**（宪法 9.11：UI kit 不作基座、样式引擎不作基座），这正是 2026-10-18 把树洞视觉层移回**自有令牌组件层**的依据之一；③`expo-blur` 已无消费者。**处置**：登记移除待办（TODO TD-74/TD-75），⛔ 不在本轮直接删包（删除会动 Metro/Babel/Jest/原生构建链，需单独一轮 + 重建验证）。

## 5.2 第四轮新增（R4-11 触感反馈，2026-11-25 所有者批准）

| 包 | 版本 | 许可证 | 含原生代码 | OTA 影响 | 该版本发布时间 | 是否强加视觉身份 |
|---|---|---|---|---|---|---|
| `expo-haptics` | 57.0.3 | MIT | **有**（android/ ios/） | 有（需新原生构建） | 2026-09-11T11:31:48Z | 否 |

用法约束：只经 `app/src/shared/haptics.ts` 调用（延迟 `require` + 兜底，旧原生包静默不震）。版本取自 SDK 57 的 `bundledNativeModules.json`。

---

## 6. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-10-02 | 首次建立。17 个直接依赖 + 9 个开发依赖逐条登记五项判据；登记 7 项被拒依赖、5 项已解决问题的排障记录、4 项未闭合 |
| v1.2 | 2026-10-07 | 按所有者授权登记 SDK57 选图、平台日期时间与 ESLint；保留真机构建验证和 lint warning 待办 |
| v1.3 | 2026-10-11 | Phase 5 XLSX 导出登记 `expo-file-system@57.0.7` 与 `expo-sharing@57.0.22`。两者均含原生代码；后续变更必须新原生构建，并保留 Android/iOS 真机保存与分享验收。 |
| **v1.1** | **2026-10-02** | **Phase 1 第二批 5 个直接依赖**（P1-02）：`@tanstack/react-query@5.96.2` · `@shopify/flash-list@2.0.2` · `@react-native-async-storage/async-storage@2.2.0` · `@react-native-community/netinfo@12.0.1` · `@ronradtke/react-native-markdown-display@9.0.3`，逐条登记五项判据（采集方式不变，`.scratch/collect-deps.js`）。新增排障记录 **#9**（react-query 两端版本漂移 → 钉到与 Web 一致）与 **#10**（原生依赖的官方 Jest mock + `setupFiles` 必须展开 preset）。修正 §4-3：`runtimeVersion` 经复检**当前无消费者**（`expo-updates` 未安装 → 无 OTA 层），不再写"阻塞首次构建" |
| v1.4 | 2026-10-18 | 补齐树洞 HeroUI 重构时漏登的 **7 个依赖**（§5.1）：`expo-blur` · `heroui-native` · `react-native-gesture-handler` · `tailwind-merge` · `tailwind-variants` · `tailwindcss` · `uniwind`。其中 `heroui-native`/`uniwind` 的**基座判定不及格**（9.11），已随 2026-10-18 树洞视觉层回退而停用消费；`expo-blur` 0 引用。移除登记为 TD-74/TD-75 |
| v1.6 | 2026-10-30 | 阶段5（A2-01 启动链路）登记 `expo-splash-screen@~57.0.10`：MIT、含原生代码（android/ ios/ podspec）→ **变更须重建**；发布时间 2026-10-12；不介入首屏视觉。判据采集方式同上；漏登会被 `p1-02-data-layer` 的准入闸门红灯（本轮实测演练了一次） |
| v1.7 | 2026-10-31 | 阶段A（R-4）登记 `expo-media-library@~57.0.5`：MIT、含原生代码（android/ ios/）→ **变更须重建**；发布时间 2026-09-11；只申请「仅保存」权限。插件增量已并入 `app.json`；`expo config --type introspect` 核对到 iOS `NSPhotoLibraryAddUsageDescription` 与 Android 写入权限，且**没有** `READ_MEDIA_IMAGES`（writeOnly 生效）。真实相册写入仍待设备 |
