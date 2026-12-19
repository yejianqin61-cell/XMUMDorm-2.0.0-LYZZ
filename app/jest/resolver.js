/**
 * Jest 解析器 —— 串起 **reanimated 官方 jest 解析器** 与 **RN 官方解析器**。
 *
 * 链路上有三方，缺一不可：
 *
 * 1. `react-native-reanimated/jest/resolver`（SDK 58 / reanimated 4.7 + worklets 0.13 起**必须**用）
 *    worklets 0.13 把 `threads.ts` 改成了 **web 版**：`runOnUISync` /
 *    `executeOnUIRuntimeSync` / `getCurrentThreadId` / `createSynchronizable` 等
 *    一律直接抛「not supported on web」，而 reanimated 的 `initializers.native.ts` /
 *    `mutables.native.ts` 在**模块顶层**就调它们。
 *    官方解析器只对一份**精选名单**（initializers / mutables / mappers / ConfigHelper /
 *    UpdateLayoutAnimations / useAnimatedRef / useAnimatedStyle / WorkletEventHandler /
 *    JSPropsUpdater / updateProps / util / css/component/AnimatedComponent）
 *    在 reanimated **内部**剥掉 `.native.*`，其余保持 native 变体。
 *    ⛔ 试过「把 reanimated 整个剥 native」——**不行**：`ReanimatedModule/js-reanimated/webUtils.ts`
 *    会 require `react-native-web/dist/cjs/exports/StyleSheet/compiler/createReactDOMStyle.js`
 *    （本项目没装 react-native-web），而 `ReanimatedModule` **不在**官方名单里。
 *    ⛔ 也试过「只剥 worklets + 手工补抛错入口」—— worklets 的 web 版是**成片**抛错的，
 *    补完 `runOnUISync` 还会撞上 `createSynchronizable`，属于打地鼠。
 * 2. `react-native-worklets/jest/resolver`（被 1 内部调用）
 *    只在 worklets 包内剥掉 `.native.*`；不剥的话 `NativeWorklets.native.ts` 构造时抛
 *    `[Worklets] Native part of Worklets doesn't seem to be initialized`。
 * 3. `@react-native/jest-preset/jest/resolver`
 *    RN 官方解析器：给 `react-native` 包删掉 `exports` 字段。
 *    ⛔ 不能省：官方 1 / 2 都是直接调 `options.defaultResolver`，会把它丢掉。
 *
 * 串法：把 3 当作「底层 defaultResolver」喂给 1。
 * ⚠️ 必须**先捕获** jest 自己的 `options.defaultResolver` 再包一层 —— 否则 RN 解析器会拿到
 *    已被我们替换过的 `defaultResolver`，自己调自己 → 无限递归。
 *
 * 依据：docs/archive/app/task/phase-0/P0-04-唯一安全区容器.md §8 执行记录。
 */
const reanimatedResolver = require('react-native-reanimated/jest/resolver');
const rnResolver = require('@react-native/jest-preset/jest/resolver');

/** @type {import('jest-resolve').SyncResolver} */
module.exports = (request, options) => {
  // jest 自己真正的默认解析器：先抓住，包装时不能再被自己覆盖（防递归）
  const jestDefaultResolver = options.defaultResolver;

  // RN 解析器只做 packageFilter（删 react-native 的 exports），底层仍走 jest 默认解析器
  const rnAwareDefaultResolver = (req, opts) =>
    rnResolver(req, { ...opts, defaultResolver: jestDefaultResolver });

  return reanimatedResolver(request, { ...options, defaultResolver: rnAwareDefaultResolver });
};
