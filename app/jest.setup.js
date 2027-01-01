/**
 * Jest 全局替身（P1-02 / P1-13）
 *
 * 依赖在 Jest 里跑不起来（原生桥 / 原生模块），用它们**官方自带**的 mock：
 *   - AsyncStorage —— 需要一个内存实现
 *   - NetInfo      —— 需要可控的连通性状态
 * ⛔ 不自己手写 mock 顶替官方 mock：官方 mock 跟着版本走，自写的会过期且失真。
 */
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock')
);

/**
 * `expo-secure-store`（P1-13）：**该包没有自带 jest mock**（实测 `57.0.4`，
 * 目录里没有任何 `*mock*` 文件），而它的方法全走原生桥 → 不 mock 会直接崩。
 * 所以这里给一个**内存实现**，行为与原生一致到"够用"：
 *   · `getItemAsync` 读不到返回 `null`（原生语义）
 *   · `deleteItemAsync` 删不存在的 key **不抛**
 * ⚠️ 与官方 mock 的区别已在此写明：这是我们**唯一**自写的替身，因为它没有官方的。
 */
jest.mock('expo-secure-store', () => {
  const store = new Map();
  return {
    __store: store,
    isAvailableAsync: jest.fn(async () => true),
    getItemAsync: jest.fn(async (key) => (store.has(key) ? store.get(key) : null)),
    setItemAsync: jest.fn(async (key, value) => {
      store.set(key, String(value));
    }),
    deleteItemAsync: jest.fn(async (key) => {
      store.delete(key);
    }),
  };
});

// Native picker binaries are absent in Jest. UI tests drive callbacks explicitly; device tests remain separate.
jest.mock('@react-native-community/datetimepicker', () => {
 const React = require('react');
 const {View} = require('react-native');
 return {__esModule:true, default:(props)=>React.createElement(View, props)};
});

// 网页容器是原生视图；测试里用普通 View 顶替，消息由用例主动触发
jest.mock('react-native-webview', () => ({ __esModule: true, default: require('react-native').View }));

// Expo Go intentionally rejects Android remote-notification registration from SDK 53.
// Most UI tests isolate the native bridge; android-expo-go-notifications.test.ts
// deliberately uses the real SDK entry point to catch import-time regressions.
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: { AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  getPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true, ios: { status: 0 } })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true, ios: { status: 2 } })),
  setNotificationChannelAsync: jest.fn(async () => null),
}));

/**
 * `react-native-worklets`（SDK 58 / 0.13.0）在 Jest 里的 **15 个「web 才抛错」入口**。
 *
 * 背景：Jest 里必须剥掉 worklets 的 `.native.*`（见 jest/resolver.js），
 * 于是拿到的是 **web 变体**，下列入口一律直接抛 `is not supported on web`：
 *   · `runtimes.ts`：createWorkletRuntime / runOnRuntime / scheduleOnRuntime /
 *     scheduleOnRuntimeWithId / runOnRuntimeSync / runOnRuntimeSyncWithId /
 *     runOnRuntimeAsync / runOnRuntimeAsyncWithId / getUIRuntimeHolder / getUISchedulerHolder
 *   · `threads.ts`：runOnUISync / executeOnUIRuntimeSync / getCurrentThreadId
 *   · `memory/`：createShareable / createSynchronizable
 *
 * 调用方不止 reanimated：`react-native-gesture-handler` 会在微任务里调 `getUIRuntimeHolder`,
 * 而那个时机在**测试跑完之后**，会把整个 suite 判成 "Test suite failed to run"。
 * ⛔ 所以不能「撞一个补一个」—— web 变体是**成片**抛错的。
 *
 * 做法：**只**把这 15 个入口换成官方 `src/mock.ts` 的实现，其余一律 `requireActual`。
 * ⛔ 不整体 mock worklets：reanimated 的非名单模块仍依赖它真实的序列化与调度实现。
 * ⚠️ 唯一的例外是 `runOnUISync`：官方 mock 是 `(cb) => cb()`，会**丢掉参数**，
 *    而 native 实现是 `runOnUISync(worklet, ...args)` 透传并返回结果
 *    （reanimated `mutables.native.ts` 就是带参调用），所以这一项按 **native 语义**手写。
 *
 * ⚠️ 升级 worklets 后如果官方 mock 少了某个名字，这里会**直接抛错**提醒复核，
 *    而不是悄悄拿到 `undefined`。
 */
jest.mock('react-native-worklets', () => {
  const actual = jest.requireActual('react-native-worklets');
  const officialMock = jest.requireActual('react-native-worklets/src/mock');

  const WEB_UNSUPPORTED = [
    'createWorkletRuntime',
    'runOnRuntime',
    'scheduleOnRuntime',
    'scheduleOnRuntimeWithId',
    'runOnRuntimeSync',
    'runOnRuntimeSyncWithId',
    'runOnRuntimeAsync',
    'runOnRuntimeAsyncWithId',
    'getUIRuntimeHolder',
    'getUISchedulerHolder',
    'runOnUISync',
    'executeOnUIRuntimeSync',
    'getCurrentThreadId',
    'createShareable',
    'createSynchronizable',
  ];

  const patched = { ...actual };
  for (const name of WEB_UNSUPPORTED) {
    if (typeof officialMock[name] !== 'function') {
      throw new Error(
        `[jest.setup] react-native-worklets 官方 mock 缺少 "${name}"，SDK 升级后需复核`
      );
    }
    patched[name] = officialMock[name];
  }

  // 官方 mock 的 `(cb) => cb()` 会丢参数；native 是透传 + 返回结果
  patched.runOnUISync = (worklet, ...args) => worklet(...args);

  return patched;
});

/**
 * `react-native-gesture-handler`（3.3.0，随 SDK 58 一起升）：**用官方 `jestSetup.js`**，不手写。
 *
 * 为什么现在才需要：GH 3.x 的 `handlers/gestures/reanimatedWrapper.ts` 在**模块顶层**就会
 * `installUIRuntimeBindings(Worklets.getUIRuntimeHolder)`，它在一个微任务里调原生模块
 * `RNGestureHandlerModule.installUIRuntimeBindings()`。Jest 里那个原生模块不存在 →
 * `TypeError: ...installUIRuntimeBindings is not a function`；
 * 而微任务的时机在**测试跑完之后**，于是整个 suite 被判成 "Test suite failed to run"
 * —— 测试本身全绿也会挂（实测 133 passed / 2 suites failed 就是这个现象）。
 *
 * 官方 `jestSetup.js` 会把 `RNGestureHandlerModule` 换成它自带的 `src/mocks/module`
 * （其中 `installUIRuntimeBindings` 是返回 true 的 no-op）。
 *
 * ⛔ 不自己手写这一个方法的 mock：官方 mock 跟着 GH 版本走，手写的会随升级失真。
 * （app 只用到 `GestureHandlerRootView`，官方 setup 里对 Pressable / touchables /
 *  GestureComponents / HostGestureDetector 的替换不会改变现有用例的渲染语义。）
 */
require('react-native-gesture-handler/jestSetup');
