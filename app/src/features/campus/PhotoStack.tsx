/**
 * 多图错位堆叠（线框 2026-12-25 所有者批准）：后面几张错开露出，左右拨开看下一张。
 *
 * 位置由 `x` 决定（`-页码 × width`），换页动画和无障碍翻页复用原来的逻辑。
 * ⚠️ 手势用原生识别：水平偏上下 50° 以内都算翻图；要在页面滚动抢走（约 8dp）之前激活，
 *    所以不能用 JS 侧的 PanResponder。
 */
import * as React from 'react';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, withSpring, type SharedValue } from 'react-native-reanimated';

/**
 * 水平移动 6dp 就认作翻图（要早于页面滚动的约 8dp）；竖直超过 16dp 才放弃。
 * 竖直阈值不能取 8：一次触摸事件可能同时带来十几 dp，45° 斜拨会被误判失败（模拟器实测）。
 * 纯竖滑不受影响：水平到不了 6dp，页面自己的滚动会先接手。
 */
export const STACK_ACTIVE_X = 6;
export const STACK_FAIL_Y = 16;
/** 后面每一张相对前一张的错开量 */
const SHIFT = 14;
const TILT = 3.5;
const VISIBLE_BEHIND = 2;
const BACK_SPRING = { damping: 16, stiffness: 220, mass: 0.7 };

/** 拨过多远或多快算换页（与看图器同一手感） */
export function stackTarget(index: number, count: number, dx: number, velocityX: number): number {
  const step = dx <= -60 || velocityX <= -700 ? 1 : dx >= 60 || velocityX >= 700 ? -1 : 0;
  return Math.min(count - 1, Math.max(0, index + step));
}

export function PhotoStack({ count, index, width, height, x, onSelect, reduceMotion, testID, pageTestID, radius, renderPage }: {
  count: number;
  index: number;
  /** 整栏宽；卡片比它窄，右侧留给露出的后几张 */
  width: number;
  height: number;
  x: SharedValue<number>;
  onSelect: (index: number) => void;
  reduceMotion: boolean;
  testID: string;
  pageTestID: (index: number) => string;
  radius: number;
  renderPage: (index: number) => React.ReactNode;
}): React.ReactElement {
  const settle = () => {
    x.value = reduceMotion ? -index * width : withSpring(-index * width, BACK_SPRING);
  };
  const pan = usePanGesture({
    runOnJS: true,
    enabled: count > 1 && width > 0,
    activeOffsetX: [-STACK_ACTIVE_X, STACK_ACTIVE_X],
    failOffsetY: [-STACK_FAIL_Y, STACK_FAIL_Y],
    onUpdate: (event) => {
      const atEdge = (index === 0 && event.translationX > 0) || (index === count - 1 && event.translationX < 0);
      // 首尾只跟 30%，松手弹回（不循环）
      x.value = -index * width + event.translationX * (atEdge ? 0.3 : 1);
    },
    onDeactivate: (event) => {
      const target = event.canceled ? index : stackTarget(index, count, event.translationX, event.velocityX);
      if (target === index) settle();
      else onSelect(target);
    },
  });
  const cardWidth = width > 0 ? width - stackPeek(count) : 0;
  return (
    <GestureDetector gesture={pan}>
      <View testID={testID} style={{ width: '100%', height: height + (count > 1 ? SHIFT * 2 : 0) }}>
        {Array.from({ length: count }, (_, page) => (
          <Card key={page} page={page} count={count} x={x} width={width} testID={pageTestID(page)}
            style={{ position: 'absolute', top: 0, start: 0, width: cardWidth > 0 ? cardWidth : '90%', height, borderRadius: radius, overflow: 'hidden' }}>
            {renderPage(page)}
          </Card>
        ))}
      </View>
    </GestureDetector>
  );
}

/** 右侧留白：露出的后几张占的宽度 */
export function stackPeek(count: number): number {
  return SHIFT * Math.min(VISIBLE_BEHIND, Math.max(0, count - 1)) + (count > 1 ? SHIFT : 0);
}

function Card({ page, count, x, width, testID, style, children }: {
  page: number;
  count: number;
  x: SharedValue<number>;
  width: number;
  testID: string;
  style: object;
  children: React.ReactNode;
}): React.ReactElement {
  const animated = useAnimatedStyle(() => {
    const depth = page - (width > 0 ? -x.value / width : 0);
    // depth < 0：已经拨走，往左飞出；> 0：还压在下面
    const gone = Math.min(0, depth);
    const under = Math.min(VISIBLE_BEHIND, Math.max(0, depth));
    return {
      opacity: depth > VISIBLE_BEHIND + 0.5 || depth <= -1 ? 0 : 1,
      transform: [
        { translateX: gone * width * 1.1 + under * SHIFT },
        { translateY: under * SHIFT * 0.6 },
        { rotate: `${gone * 10 + under * TILT}deg` },
      ],
    };
  }, [page, width]);
  return <Animated.View testID={testID} style={[style, { zIndex: count - page }, animated]}>{children}</Animated.View>;
}
