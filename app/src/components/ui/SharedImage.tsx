/**
 * SharedImage —— 列表图 → 详情大图的共享元素转场（issue 164）。
 * 两端给同一个 `sharedTag` 才会衔接；系统减弱动态效果时退回普通图片。
 *
 * 依赖 reanimated 的实验性静态开关 `ENABLE_SHARED_ELEMENT_TRANSITIONS`
 * （`package.json` → `reanimated.staticFeatureFlags`）：改动后必须重打原生包；
 * 关掉开关时标签被忽略，只是没有转场，页面不受影响。
 */
import * as React from 'react';
import { Image, type ImageProps } from 'expo-image';
import Animated, { SharedTransition } from 'react-native-reanimated';

import { useTheme } from '@/design-system/theme';

const AnimatedImage = Animated.createAnimatedComponent(Image);
const TRANSITION = SharedTransition.duration(280);

export function SharedImage({ sharedTag, ...props }: ImageProps & { sharedTag?: string }): React.ReactElement {
  const { reduceMotion } = useTheme();
  if (!sharedTag || reduceMotion) return <Image {...props} />;
  // key：列表复用单元格时标签会变，而 reanimated 只在挂载时登记标签
  return <AnimatedImage key={sharedTag} {...props} sharedTransitionTag={sharedTag} sharedTransitionStyle={TRANSITION} />;
}

/**
 * 详情页首帧就要有图，转场才接得上，而详情数据还没回来 →
 * 列表点开时先记下图片和名称（名称是图片的无障碍标签，前后一致才不会在动画途中刷新图片）。
 * 只留最近一次；直接进详情页时没有记录，照常显示骨架。
 */
type Opened = { uris: readonly string[]; name: string };
const NONE: Opened = { uris: [], name: '' };
let opened: (Opened & { tag: string }) | null = null;

export function rememberShared(tag: string, uris: readonly string[], name: string): void {
  opened = { tag, uris, name };
}

export function sharedFor(tag: string): Opened {
  return opened?.tag === tag ? opened : NONE;
}
