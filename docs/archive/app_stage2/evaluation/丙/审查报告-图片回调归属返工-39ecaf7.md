## 1. 本轮要求与完成程度

**原 D-1 图片状态污染关闭。树洞阅读链路实现与自动验证通过复核，待真实接口、设备及人类验收。**

日期：2026-10-30（Asia/Shanghai）；版本1.1；使用easy-audit。
规格轴和规范轴由两个只读子Agent并行，主Agent独立执行关键测试与补充探针；没有code-review技能，按独立流程审查。
范围仅为原缺陷和本次修改直接影响的请求生命周期、反馈及页面组合，不重新全面审计树洞模块。

交付列使用“已交付、部分交付、未交付”。每行按4项实现/自动验收成立数计完成度，四舍五入至5%。
下表16/16项成立，100%仅指本次修复与证据，不包含真实接口、设备帧渲染、原生手势或非实现者体验。

| 要求 | 来源 | 交付 | 完成度 | 四项验收及证据 |
| --- | --- | --- | --- | --- |
| R-1 跨图迟到回调 | [原审查P-1](审查报告-树洞自然高度阅读-fc3c9df.md)；本次第1点 | 已交付 | 100%（4/4） | B成功后A旧成功/失败无效、无错误/重试、无骨架、可预览；正式2例 |
| R-2 尝试代次隔离 | 原审查P-1；本次第2/3点 | 已交付 | 100%（4/4） | 重试加载中、重试新成功、A→B→A、未加载快速切换；正式5例 |
| R-3 媒体身份与生命周期 | 原审查P-1；本次第4点 | 已交付 | 100%（4/4） | 换帖/URL隔离、列表重排、卸载/空列表重挂、同内容有效请求保留；2正式+4探针 |
| R-4 原操作与交付证据 | [返工任务书](../../task/丙/树洞阅读/Task-树洞-图片回调归属返工.md)；本次第5点 | 已交付 | 100%（4/4） | 加载失败重试、切图预览、关键回归与完整记录、lint范围/规则不变 |

### 提交链与准确差异

工作区为 `D:/VsCodeProjects/dorm/XMUMDorm-2.0.0-LYZZ-app`，分支dev-gjl；开工跟踪文件干净。
人类授权保留的七个未跟踪技能目录及许可证排除审查，未清理、暂存或提交。

| 节点 | 完整SHA | 角色 |
| --- | --- | --- |
| 起点 | 19242c48d0df1cb0788f466325fdc189ee05efca | 原限定审查 |
| 任务书 | e7432bdc65ea0669ff9845ee3cbf34ed1adf1490 | 返工边界先行 |
| 测试 | c488b09d1004f2d878292da3a359d9e76131bdb1 | 新增9项失败用例 |
| 代码 | 56cd6d521ccbe634f55af28c80af8ca4ca4e76ac | 请求归属修复 |
| 审查终点 | 39ecaf78abf0c3475e473edc210d0273b9638ab3 | 仅补交付文档 |

上述节点是顺次父子，无merge；本次使用 `git diff 19242c4...39ecaf7` 和对应git log。
差异共7文件、294增70删：TreeholeMedia.tsx、p2x-treehole-media.test.tsx及5份丙阅读材料。
`git diff --quiet 56cd6d5 39ecaf7 -- app`退出0；正式测试自c488b09之后未变，修复前后对照使用同一套用例。
未改公共UI、路由、词条、依赖、测试/lint配置、列表缓存、删除、账号隔离或其他业务实现。

### 独立行为验证

| 检查 | 本次独立结果 | 对应证据 |
| --- | --- | --- |
| 正式测试对修复前组件 | 9失败、18通过，退出1，32.579秒 | 与原red记录的9/18相符 |
| 当前受影响回归 | 10套件195项通过，退出0，21.214秒 | 包含媒体27项及阅读返回组合 |
| 生命周期补充探针 | 4项通过，退出0，29.652秒 | 重排、卸载、空列表、新数组同内容 |
| 原媒体green记录 | 27项通过，退出0，8.535秒 | 18既有+9新增 |
| 原完整verify记录 | 183套件1963项通过，16跳过 | 类型和四项尺子均通过，未重跑全量 |
| 原lint及本次源码核对 | 全量0错误374警告 | 媒体文件2警告降到1警告 |

当前回归在app执行：

```powershell
npm run test:ci -- --runInBand --testPathPattern='p2x-bing-campus|p2x-treehole|p2x-bing-wall-publish' --silent
```

修复前独立验证没有切换或覆盖工作区：从git读取c488b09正式测试及19242c4组件，写入系统TEMP。
测试只把原相对renderApp导入改为同一helper的绝对别名；其余断言不改。
临时配置继承app/jest.config.js，使用精确moduleNameMapper将TreeholeMedia导入指向旧源码，其余真实依赖不改。
修复后由当前正式配置运行相同用例；9项全部由红转绿，旧18项保持通过，不靠修改期望值通过。

探针使用真实TreeholeMedia、expo-image事件包装回调、读屏切图、重试及预览；不只验证辅助函数。
正式测试位置为[p2x-treehole-media.test.tsx:201](../../../../../app/src/__tests__/p2x-treehole-media.test.tsx#L201)。
页面接线仍为CampusDetailScreen→TreeholePostDetail→TreeholeMedia，公共路由及详情组合未改；相关campus测试覆盖同一组件。
这些测试模拟原生事件和路由/滚动回调，不能证明系统返回栈、原生动画、图片解码及视觉体验已通过。

补充探针逐项实测：
- 卸载后重新挂同一帖子/URL，旧成功和失败被忽略；新请求仍能失败、重试成功并预览。
- URL列表清空后恢复同一列表，旧事件无效，新请求仍可失败、重试及预览。
- `[A,B]`重排为`[B,A]`，旧A事件不影响当前B；B有效事件仍可完成。
- 仅创建同内容的新数组，原有效请求回调仍能结束骨架，不因数组对象变化误重置。

临时文件目录为系统TEMP的 `stage2-media-owner-review-20261030`，包含formal.test.tsx、before.tsx、before.cjs及extra.test.tsx、extra.cjs。
重跑临时探针在app执行以下命令；临时配置仅用于审查，未写入或修改正式配置。

```powershell
$reviewTemp = Join-Path $env:TEMP 'stage2-media-owner-review-20261030'
node ./node_modules/jest/bin/jest.js --config "$reviewTemp/before.cjs" --runTestsByPath "$reviewTemp/formal.test.tsx" --runInBand --silent
node ./node_modules/jest/bin/jest.js --config "$reviewTemp/extra.cjs" --runTestsByPath "$reviewTemp/extra.test.tsx" --runInBand --silent
```

本次日志在TEMP：`stage2-media-owner-review-red-20261030.log`、`stage2-media-owner-review-key-20261030.log`、`stage2-media-owner-review-lifecycle-20261030.log`。
TEMP可能被清理，持续回归依据是已提交正式9项测试、其测试提交和修复提交；上述4项只是本次补充证据，不计入正式1963项。

### 2026-10-30 固定快照独立复测补充

本次收到同一限定复核指令后，复用既有报告并复测固定终点，未把当前HEAD误作审查终点。
`git fetch origin`成功，个人远端及main无HEAD未包含的提交；工作区跟踪文件开工干净。
既有未跟踪技能、根AGENTS.md及docs/agent-handoff/均保留并排除，未清理或纳入提交。
easy-workflow沿用团队已核对的 `2d501095d919d2e1960ae7caf860b8cafd6c7686`，未安装或升级。
本次规格轴、规范轴分别由只读子Agent审查固定差异，均无可复现验收缺陷；主Agent独立运行下列测试。

快照根目录为系统TEMP的 `stage2-callback-fixed-20261030-repeat`。
以 `git archive 39ecaf7`导出app、shared、scripts和tokens，app/node_modules仅链接既有依赖。
目标与当前工作区的package、lock、Jest配置和setup无差异，未安装依赖或改正式配置。
修复前对照只将TreeholeMedia映射到 `git show 19242c4:app/src/features/campus/TreeholeMedia.tsx`导出的源码。
正式测试取39ecaf7，且与c488b09逐字一致；其它源码及实际页面组合均取固定终点快照。

| 独立复测 | 实测结果 | 退出码 | 快照app下日志 |
| --- | --- | --- | --- |
| 修复前正式27项 | 9失败、18通过，59.586秒 | 1 | red-repeat.log |
| 修复后受影响回归 | 10套件195项通过，112.860秒 | 0 | affected-repeat.log |
| 生命周期4探针 | 4项通过，10.369秒 | 0 | lifecycle-repeat.log |

媒体27项包含在195项内。9项失败均是骨架、错误或预览断言，修复后同一套正式用例全部通过。
4探针复用前次审查内容，覆盖卸载重挂、清空恢复、重排、同内容新数组，未计入正式1963项。
它们在快照内新增临时测试文件，仅用于审查；工作区业务代码和正式测试没有变化。
首次临时夹具因工作目录与模块解析路径设置错误未启动测试；修正后取得表中结果，启动错误不计为缺陷或红证据。

在快照app目录可复现：

```powershell
npm run test:ci -- --runInBand --testPathPattern='p2x-bing-campus|p2x-treehole|p2x-bing-wall-publish' --silent
node ./node_modules/jest/bin/jest.js --config ../red.cjs --runTestsByPath ./src/__tests__/p2x-treehole-media.test.tsx --runInBand --silent
node ./node_modules/jest/bin/jest.js --runTestsByPath ./src/__tests__/audit-extra.test.tsx --runInBand --silent
```

TEMP证据可能被系统清理；持续可复现依据仍是已提交正式测试及前后源码SHA。
原始完整验证日志及lint日志仍在，核对可信，本次未重跑全量，也未把后续保存阶段的1994项混作本轮1963项。

### 完整记录与lint变化核对

原 `stage2-bing-media-owner-verify-20261030.log`具备typecheck、全量Jest、四项尺子的完整串行执行链，最终tokens成功。
Jest实测180.672秒，185套件1979项中183套件1963项通过，2套件16项跳过；与交付文档一致。
跳过仍为live-backend-contract十项和live-api-layer六项，缺真实环境与凭据；跳过不算通过。
debt、contrast、brand、tokens全通过，34个textSafe令牌达标，check模式未写生成文件。
原媒体、相关回归和lint日志也存在；时间在代码提交00:26:55之后、文档提交00:31:04之前，符合记录对应关系。
原相关回归195项耗时21.050秒，本次独立195项耗时21.214秒，差异仅是运行耗时。

本次用app工作目录的当前ESLint对19242c4与56cd6d5同一路径源码分别lintText，独立实测退出0：

```text
19242c4 errors=0 warnings=2: set-state-in-effect(line304), refs(line330)
56cd6d5 errors=0 warnings=1: refs(line328)
```

375降到374的原因是媒体身份改为key重挂，删除原setIndex复位effect，随之消失1项set-state-in-effect。
refs警告仍保留，未新增eslint-disable、skip、规则变更或缩小扫描范围。
原全量验证和lint证据可信，且代码树未变，本轮遵照要求不无理由重跑完整验证。

## 2. 本轮缺陷：规格轴与规范轴

原 D-1 图片状态污染关闭，本轮未发现请求归属修复仍违反上述验收条件的可复现缺陷。

规格轴：帖子ID与实际URL序列构成组件key；切图/重试递增revision，完成回调核对代次、实际URL与loading状态。
[TreeholeMedia.tsx:99](../../../../../app/src/features/campus/TreeholeMedia.tsx#L99)隔离媒体身份，
[第252行](../../../../../app/src/features/campus/TreeholeMedia.tsx#L252)使用函数式状态更新核对最新请求，避免闭包沿用旧状态。
[第314行](../../../../../app/src/features/campus/TreeholeMedia.tsx#L314)使卸载实例的动画提交令牌失效。
同URL重试和A→B→A虽然媒体身份相同，也不会因index或URL相同而复用旧代次。

规范轴：修改符合返工任务允许路径，在现有媒体组件内完成；未引入通用框架或越过公共单写者边界。
骨架、失败提示、重试按钮、切图和预览均保留，自动测试验证有效请求仍可驱动这些入口；没有隐藏反馈来掩盖问题。
无必须返工项，也无本范围内需另列的非阻塞改造建议；工具规则和未经复现的smell不作为缺陷。
本结论不扩大为整个树洞模块、全部既有动画机制或真实设备体验的全面审计结论。

## 3. 后续安排与外部验收

### 原 P-1 图片状态归属保护收口

原计划验收点已由正式测试及独立探针证明，无新增缺陷，因此无新的返工计划。
准确状态为“树洞阅读链路实现与自动验证通过复核，待真实接口、设备及人类验收”。
原删除和列表状态关闭结论保持；阅读正文、返回及本轮请求归属已有独立自动证据，不因外部待验退回未开工。

### 审查终点时的后续计划（历史）

现行[丙实施计划Phase 2](../../task/丙/实施计划.md)的阅读部分已完成本次限定复核，后续仍为评论定位和当前图片保存。
可独立推进的是当前图片保存任务的模块准备：核对现有URL入口、saved/permission-denied/failed回执及具体允许路径，补齐任务书。
这不依赖先把全部公共接线完成，但实际图库写入/权限实装须落实J-7/J-8的单写者、兼容依赖、配置及新构建。
评论定位实现须先落实J-4/J-5的路由参数、模块props及公共回复展开能力；它不作为图片保存准备的统一门禁。
这些是现行计划入口，不是本次审查新增授权；下一项业务实施仍需对应任务指令，本轮不启动。

### 按当前实施计划核对下一项

本次复测工作区HEAD为 `2c1736ca6f44d800433ba8bc67b2d5c9598db782`，已包含后续图片保存模块。
该模块已有[独立复核](审查报告-图片保存模块-9cbcf99.md)，本轮不重复审查，也不把其代码纳入39ecaf7结论。
按当前[实施计划Phase 3](../../task/丙/实施计划.md)，下一项可独立准备的是万能墙首模板列表/详情一致呈现。
前置为核对真实模板与列表、详情、发布业务字段，先写准确任务书及允许路径，并复用既有组件和接口。
公共发布宿主、UI、词条与配置继续由指定单写者负责；首模板模块工作不以图库或评论公共接线全部完成为门禁。
图片保存的实际相册验收仍依赖甲接原生配置、词条、路由和新构建；评论定位仍依赖相应路由参数与回复展开能力。
本次不启动上述任务，不把独立模块的自动验证结论扩大为集成验收。

### 剩余真实接口、设备与人类验收

- 真实接口：搜索/筛选/服务端分页、图片失败与恢复、401/403/404、双账号及弱网迟到响应。
- 设备：Android13/14/15与iOS，覆盖长文/空/加载失败、无图/单图/多图/异常比例，以及主题和字体缩放。
- 原生交互：切图、减少动态、系统返回保位、刷新与重读位置、广场手势及操作可达，分别留录像。
- 人类体验：非实现者以同一构建独立复验，记录机型、系统、构建、语言、主题、字号、导航、网络、预期/实测及脱敏证据。
- 甲公共接线：J-6整体吸顶、评论与图库按各自依赖跟踪。39ecaf7时保存尚未实装；后续模块已交付，原生及公共接线仍未集成。

没有新的设备条件或本阶段设备证据，未重复探测；自动回调测试不推定视觉、原生手势或人类体验通过。
本轮只修改本报告和必要索引，不改业务代码，不发送其他对话消息、不push、不自动进入下一任务。

### 变更记录

- 2026-10-30：版本1.1补充固定39ecaf7快照复测，维持原缺陷关闭；区分审查时后续计划与当前计划。
