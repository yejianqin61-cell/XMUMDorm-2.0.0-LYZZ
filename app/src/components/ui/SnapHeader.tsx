/**
 * 吸顶页头：页头只有「展开」「收起」两种状态，⛔ 没有停在一半的样子。
 *
 * 做法：整列比可视区高出一个页头，收起时用原生驱动把整列上移一个页头 ——
 * 只动 transform，列表尺寸不变，所以不会边滚边重排、也不会内容滚两倍。
 * 列表经 `SquarePaneScrollScope` 上报滚动位置（`ListScreen` 已接好），页面不用改列表。
 *
 * ⛔ 手指还按着时不许吸附：整列一移，列表就在手指底下挪了位置，安卓会把它当成反向滑动，
 * 滚动位置弹回 0 又展开，循环起来就是抽搐。所以拖动中只记位置，松手时才决定。
 */
import * as React from 'react';
import { Animated, Easing, View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { SquarePaneScrollScope, type SquarePaneScrollHandle } from '@/features/square/SquarePaneScroll';

/** 滚过这个距离（dp）才收起，避免手指轻碰就跳 */
export const SNAP_THRESHOLD = 12;
export const SNAP_DURATION = 180;

/** 下一状态：向下滚过阈值 → 收起；回到顶端 → 展开；中途反向滚不变。 */
export function nextSnap(collapsed: boolean, offset: number, previous: number): boolean {
  if (offset <= 0) return false;
  if (offset > previous && offset > SNAP_THRESHOLD) return true;
  return collapsed;
}

export type SnapHeaderProps = {
  header: React.ReactNode;
  /** 当前页的键；切页时按该页自己的滚动位置决定展开与否 */
  activeKey: string;
  /** 吸顶条 + 内容；内容里每一页用 `renderPane` 包一层 */
  children: (renderPane: (key: string, content: React.ReactNode) => React.ReactNode) => React.ReactNode;
  testID?: string;
};

export function SnapHeader({ header, activeKey, children, testID }: SnapHeaderProps): React.ReactElement {
  const theme = useTheme();
  const [height, setHeight] = React.useState(0);
  const [headerHeight, setHeaderHeight] = React.useState(0);
  const [collapsed, setCollapsed] = React.useState(false);
  const offsets = React.useRef<Record<string, number>>({});
  const activeRef = React.useRef(activeKey);
  /** 正在拖的页 → 按下时的滚动位置 */
  const drags = React.useRef<Record<string, number>>({});
  const shift = React.useRef(new Animated.Value(0)).current;

  // 切到一个还在顶部（或空）的页：展开，否则它没有东西可滚、页头就回不来
  React.useEffect(() => {
    activeRef.current = activeKey;
    if ((offsets.current[activeKey] ?? 0) <= SNAP_THRESHOLD) setCollapsed(false);
  }, [activeKey]);

  React.useEffect(() => {
    Animated.timing(shift, {
      toValue: collapsed ? -headerHeight : 0,
      duration: theme.reduceMotion ? 0 : SNAP_DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [collapsed, headerHeight, shift, theme.reduceMotion]);

  const handles = React.useRef<Record<string, SquarePaneScrollHandle>>({});
  const handleFor = (key: string): SquarePaneScrollHandle => {
    const existing = handles.current[key];
    if (existing && existing.bottomInset === headerHeight) return existing;
    handles.current[key] = {
      tab: key,
      // 恒为 false：下拉刷新控件不随收起来回装卸（装卸会让安卓列表跳一下）
      collapsed: false,
      bottomInset: headerHeight,
      reportOffset: offset => {
        const previous = offsets.current[key] ?? 0;
        offsets.current[key] = offset;
        if (key !== activeRef.current || drags.current[key] !== undefined) return;
        setCollapsed(current => nextSnap(current, offset, previous));
      },
      beginDrag: () => {
        drags.current[key] = offsets.current[key] ?? 0;
      },
      endDrag: offset => {
        const start = drags.current[key] ?? offsets.current[key] ?? 0;
        delete drags.current[key];
        offsets.current[key] = offset;
        if (key === activeRef.current) setCollapsed(current => nextSnap(current, offset, start));
      },
    };
    return handles.current[key];
  };

  return (
    <View testID={testID} style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}
      onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      <Animated.View
        style={[height > 0 ? { height: height + headerHeight } : { flex: 1 }, { transform: [{ translateY: shift }] }]}>
        <View testID="snap-header" onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}
          accessibilityElementsHidden={collapsed} importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}>
          {header}
        </View>
        {children((key, content) => (
          <SquarePaneScrollScope handle={handleFor(key)}>{content}</SquarePaneScrollScope>
        ))}
      </Animated.View>
    </View>
  );
}
