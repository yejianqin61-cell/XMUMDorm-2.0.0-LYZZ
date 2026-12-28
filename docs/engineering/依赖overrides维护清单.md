# 依赖 `overrides` 维护清单

- **建立日期**：2026-12-04（依赖漏洞清零那一轮的配套）
- **复跑方式**：`npm run check:overrides`（= `node tools/check-overrides.js`）
  - `--json` 机器可读；`--no-audit` 离线；`--strict` 把 moderate/low 漏洞与强制覆盖也变成失败
  - 每次运行都会重写 `docs/engineering/overrides-check-report.txt`
- **退出码**：0 = 无 high/critical 漏洞；1 = 有；2 = 工具自身出错（读不到 `package.json`）

## 当前状态（2026-12-19，SDK 58 合入 main 前复跑；删除顶层 `ws` 覆盖后）

| 指标 | 数值 |
| --- | --- |
| 覆盖规则总数 | 13（根 4 / app 9，其中 app 含 2 条嵌套） |
| 强制覆盖的依赖边 | 18 条 |
| 其中跨破坏性版本 | 15 条 |
| 未管到任何边的覆盖（失效） | 0 条 |
| 三个工程 `npm audit --omit=dev` | 根 **2 high + 5 moderate**（high 为 12-07 之后新出的 `unzipper` Zip Slip，经 `exceljs` 引入，**待处理**）/ app **6 moderate**（`css-what`、`semver` 新通告，经 `react-native-svg` 等引入）/ frontend 0 |

## 判定模型（别再算错）

`overrides` 作用在**依赖边**（谁 → 依赖什么）上，不是作用在「实例」上：

1. 每条边按 `node_modules` **向上查找**决定自己实际用哪一份副本（`node_modules/ws` / `node_modules/expo/node_modules/ws` / … 可以同时存在）。
2. 哪条覆盖规则管这条边，取决于**边的发起方是否位于某个嵌套 scope 的子树里**（含它自己）；嵌套规则优先于顶层规则，最内层 scope 优先。
3. 因此把「某包所有副本 × 所有依赖方」做笛卡尔积会**凭空造出冲突**。第一版工具就犯了这个错（把 `@expo/ws-tunnel` 的嵌套覆盖算成顶层覆盖，报出「metro 要求 ^7.5.10，实际 8.23.1」这种不存在的冲突），现已按边重写。

## 一、根工程（后端）4 条

| 覆盖 | 范围 | 修的漏洞（见 2026-12-04 报告 §3.1） | 当前是否强制覆盖 | 升级时复查什么 |
| --- | --- | --- | --- | --- |
| `body-parser` | `^1.20.9` | high（express 锁 `~1.20.3`） | **否** —— express 的 `~1.20.3` 已允许 1.20.9 | express 升 5.x 时确认是否仍需要 |
| `qs` | `^6.17.1` | moderate | **是**（body-parser `~6.16.0`、express `~6.14.0`） | 同上 |
| `uuid` | `^11.1.1` | moderate（exceljs 锁 `^8.3.0`） | **是，跨破坏性版本** | exceljs 升级后能否删掉 |
| `fast-xml-parser` | `^5.12.1` | moderate（`@aws-sdk/xml-builder` 锁 `5.7.1`） | **是** | `@aws-sdk/*` 升级时复查 |

## 二、`app`（Expo / React Native）9 条

| 覆盖 | 范围 | 修的漏洞（见报告 §3.2） | 当前是否强制覆盖 |
| --- | --- | --- | --- |
| `cross-spawn` | `^7.1.0` | critical（Windows 命令注入，构建期） | 否（4 条边都允许 7.1.2） |
| `markdown-it` | `^14.3.3` | high（App 内 Markdown 渲染二次方 DoS） | 否 |
| `node-forge` | `^1.4.4` | high（签名伪造 / DoS） | 否 |
| `@expo/ws-tunnel` → `ws` | `^8.23.1` | high（8.x 副本） | 否 |
| `jsdom` → `ws` | `^8.23.1` | high（8.x 副本） | 否 |
| `terser` | `^5.51.3` | moderate | 否 |
| `glob` | `^14.0.6` | moderate | **是，9 条边全部跨破坏性版本** |
| `minimatch` | `^11.0.8` | moderate | **是，8 条边全部跨破坏性版本** |
| `zod` | `^4.6.7` | high（`@expo/cli` 锁 `^3.25.76`） | **是，跨破坏性版本** |

> **2026-12-19 删除顶层 `ws ^7.5.14`**：它把 `@expo/cli`（声明 `ws ^8.x`）压成 7.5.14，Expo CLI 拿不到 ws 8 的 `WebSocketServer`，release 打包失败（[LS-008](../lessons/教训登记册.md)）。
> 删除后 RN / metro / dev-middleware 按自己声明的 `^7.5.10` 仍解析到 **7.5.14**（7.x 最新，即漏洞修复版本），`@expo/cli` 拿到 ws 8；
> 由 `app/src/__tests__/ls-008-overrides-expo-cli-ws.test.ts` 守护（顶层不得再出现 `ws` 覆盖、`@expo/cli` 的 ws 必须满足其声明范围、ws 7 副本 ≥ 7.5.14）。

> **SDK 58 升级后删除的 2 条**（2026-12-07）：`decode-uri-component ^0.5.1` 与 `uuid ^11.1.1`。
> 判定依据：`npm ls uuid decode-uri-component` 在 app 下为 `(empty)`、`node_modules` 里两个包都不存在、
> 源码 0 处 import → 属「未管到任何边的覆盖」，按第四节删除；`app/jest.config.js` 里为它们配套的
> `moduleNameMapper`（`^uuid$`）与 `transformIgnorePatterns` 例外**一并删除**。

## 三、跨破坏性版本的 4 条（升级时最危险）

这些覆盖让依赖方拿到了**它声明范围之外**的版本，目前靠测试全绿证明没炸，但上游一旦升级就可能出事：

| # | 覆盖 | 依赖方声明 | 实际拿到 | 已知配套改动 |
| --- | --- | --- | --- | --- |
| 1 | 根 `uuid` | `exceljs` `^8.3.0` | 11.1.1 | 无 |
| 2 | app `glob` | `@expo/config` 等 `^13.0.0`、`jest-*` `^7.1.3` | 14.0.7 | 无 |
| 3 | app `minimatch` | eslint 系 `^3.1.5`、`@expo/fingerprint` `^10.2.2` | 11.0.10 | 无 |
| 4 | app `zod` | `@expo/cli` `^3.25.76` | 4.6.7 | 已用 `expo config --type public` 冒烟验证 CLI 仍能解析配置 |

> 原表的 app `ws`（`@expo/cli` `^8.12.1` → 7.5.14）**正是打坏 release 打包的那一条**，当时记的「Expo CLI 冒烟通过」只覆盖了 dev server，没覆盖 release 打包；已于 2026-12-19 删除（见第二节）。
> 原表里的 app `uuid`（`xcode ^7.0.3` → 11.1.1）与 app `decode-uri-component`（`query-string ^0.2.2` → 0.5.1）
> **已随 SDK 58 升级删除**：上游不再依赖它们，配套的 `app/jest.config.js` 映射也一并删除（见第二节）。

## 四、什么时候可以删掉一条覆盖

工具对「所有边的声明范围都已允许当前版本」的规则会打 `[INFO] 覆盖技术上可移除` —— **但不要直接删**：

1. 先跑 `npm run check:overrides` 确认这条规则的状态（是「可移除」还是「强制覆盖」）。
2. 从对应 `package.json` 删掉这条覆盖 → `npm install`。
3. 重跑 `npm run check:overrides`：**audit 必须仍是 total 0**。移除后 npm 会按上游范围重新解析，很可能回落到当初有漏洞的版本。
4. 跑该工程门禁：
   - 根：`npm run check:routes-cjs`、`npm run check:server-load`、`npm test -- --runInBand`
   - app：`npm run typecheck`、`npm run rulers`、`npm run test:ci`
   - frontend：`npm run lint`、`npm run build`
5. audit 变脏或门禁变红 → 恢复这条覆盖。

## 五、和 Expo SDK 升级的关系（重要）

SDK 57 → 58 会整体替换 `expo` / `@expo/cli` / `@expo/config` / `expo-router` 等包，而它们正是 `glob` / `minimatch` / `zod` / `ws` / `uuid` / `decode-uri-component` 这几条覆盖的**依赖方**。因此：

- SDK 升级**完成后必须重跑** `npm run check:overrides`；
- 重点看两类变化：**「未管到任何边的覆盖」**（说明上游已经不需要这条覆盖，可以按第四节删掉）与**新增/消失的跨破坏性版本**；
- 若上游把范围放宽到已修复版本，对应覆盖应当删除，而不是留着继续强制。

**实测（2026-12-07，SDK 57 → 58）**：升级后 app 立刻出现 2 条「未管到任何边的覆盖」（`uuid`、`decode-uri-component`），
已按上述规则删除，并同步删掉 `app/jest.config.js` 里为它们配套的两处映射；
`app/package-lock.json` 与 `node_modules` 本来就不含这两个包，**因此不需要重新 `npm install`**。

## 六、工具的局限

- 只读 `package.json` + `package-lock.json`，**不校验 `node_modules` 实际安装**是否与锁文件一致。
- `peerDependencies` 的边按「向上查找」推断实际副本；peer 未安装时显示为「未解析」，属正常。
- audit 结果取决于网络与 npm registry 当时的 advisory 数据；`--no-audit` 可离线只做覆盖分析。
- 判定范围冲突需要 `semver`（借根工程 `node_modules/semver`）；缺失时一律标为「无法判定」，不会假装判定成功。

## 七、根工程的 glob advisory（6 moderate，2026-12-07 现状）

- 现象：根工程 `npm audit --omit=dev` = **6 moderate**，但**只有一条 advisory**：
  [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) —— `glob` ≤14.0.5，
  「`root` / `cwd` 路径含花括号时，绝对 `ignore` 规则被静默绕过」（CWE-20 / CWE-693）。
- 6 个条目是**同一条 advisory 沿依赖链展开**：`exceljs → archiver → archiver-utils → glob`、
  `zip-stream → archiver-utils → glob`、`fstream → rimraf → glob`。
- npm 给的 `fixAvailable` 是把 `exceljs` 降到 `0.3.0`（跨大版本）→ **不可行**。
- **当前处置：不加根工程 `glob` override，登记为待处理风险。** 理由：
  1. 受影响的 `glob` 副本是 `archiver-utils` / `fstream` / `rimraf` 声明的**旧大版本**，要压到已修复的 `14.0.6+`
     属于**跨破坏性版本的强制覆盖**，而且落在**后端运行时**的打包路径上；
  2. 本项目的 Excel 导出只做 `archive.append()`，**不调用 `archiver.glob()`** —— 触发条件
     （攻击者可控的 `root`/`cwd` + 花括号 + 绝对 `ignore`）在当前代码里不成立；
  3. 后端测试目前因 `sanitize-html` / `htmlparser2` 纯 ESM 而**有 18 个套件无法启动**，
     没有可用的回归网来证明这条强制覆盖安全 —— **门禁恢复前不做**。
- **复核条件**：后端门禁恢复全绿后，可按第四节流程试加根 `glob` override（`^14.0.6`），
  并补一条「`archiver` 真实打包 zip」的冒烟用例；audit 必须回到 total 0，否则恢复为不加覆盖。
