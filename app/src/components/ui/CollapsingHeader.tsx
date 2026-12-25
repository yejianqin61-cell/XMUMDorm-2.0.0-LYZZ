/**
 * 会收起的页头：往下划时，标签条上面的部分跟着列表一起上移，标签条顶到顶部就停住。
 *
 * ⛔ 不做吸附（所有者 2026-12-25）：松手停在哪就是哪，不自动滚到某一档。
 *
 * 页头悬浮在内容上方，位移由原生滚动事件直接映射（一比一），列表自己从头到尾不被移动、
 * 不改尺寸。旧做法用动画去挪整列（含正在滚的列表），安卓会当成反向滑动而来回弹。
 */
import * as React from 'react';
import { Animated, PanResponder, View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { SquarePaneScrollScope, type PaneScroller, type SquarePaneScrollHandle } from '@/features/square/SquarePaneScroll';

/** 松手后等这么久没有惯性，就算停稳 */
export const SETTLE_DELAY = 60;

/** 滚动位置 → 页头位移：一比一，滚过一个页头就停 */
function followHeader(scrollY: Animated.Value, headerHeight: number): Animated.AnimatedInterpolation<number> | number {
  return headerHeight > 0
    ? scrollY.interpolate({ inputRange: [0, headerHeight], outputRange: [0, -headerHeight], extrapolate: 'clamp' })
    : 0;
}

export type CollapsingHeaderProps = {
  header: React.ReactNode;
  /** 吸顶的标签条 */
  tabs: React.ReactNode;
  /** 当前页的键 */
  activeKey: string;
  /** 内容；每一页用 `renderPane` 包一层 */
  children: (renderPane: (key: string, content: React.ReactNode) => React.ReactNode) => React.ReactNode;
  testID?: string;
};

type Pane = { scrollY: Animated.Value; offset: number; start: number; dragging: boolean; scroller: PaneScroller | null };

export function CollapsingHeader({ header, tabs, activeKey, children, testID }: CollapsingHeaderProps): React.ReactElement {
  const theme = useTheme();
  const [height, setHeight] = React.useState(0);
  const [headerHeight, setHeaderHeight] = React.useState(0);
  const [tabsHeight, setTabsHeight] = React.useState(0);
  const [collapsed, setCollapsed] = React.useState(false);
  const live = React.useRef({ activeKey, headerHeight, shift: 0, animated: true });
  live.current.headerHeight = headerHeight;
  live.current.animated = !theme.reduceMotion;

  const panes = React.useRef<Record<string, Pane>>({});
  const paneFor = (key: string): Pane => (panes.current[key] ??= {
    // 页头收着时才第一次打开的页：直接按收起画，不先弹出页头
    scrollY: new Animated.Value(live.current.shift), offset: live.current.shift,
    start: 0, dragging: false, scroller: null,
  });

  /** 换页时页头不能跳：其余各页的页头部分和当前页对齐，已经滚到更深处的保持原位 */
  const align = React.useCallback((key: string) => {
    const pane = panes.current[key], full = live.current.headerHeight;
    if (!pane) return;
    const wanted = live.current.shift >= full - 1 ? Math.max(pane.offset, full) : live.current.shift;
    if (Math.abs(pane.offset - wanted) > 1) pane.scroller?.scrollTo(wanted, false);
  }, []);

  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelSettle = React.useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  React.useEffect(() => cancelSettle, [cancelSettle]);

  /** 停稳后只做两件事：记住页头收了多少、让其他页对齐。⛔ 不滚动当前页 */
  const settle = React.useCallback((key: string) => {
    cancelSettle();
    const pane = panes.current[key], full = live.current.headerHeight;
    if (!pane || pane.dragging || key !== live.current.activeKey) return;
    live.current.shift = Math.max(0, Math.min(pane.offset, full));
    setCollapsed(full > 0 && live.current.shift >= full - 1);
    for (const other of Object.keys(panes.current)) if (other !== key) align(other);
  }, [cancelSettle, align]);
  const settleSoon = React.useCallback((key: string) => {
    cancelSettle();
    timer.current = setTimeout(() => settle(key), SETTLE_DELAY);
  }, [cancelSettle, settle]);

  React.useLayoutEffect(() => {
    live.current.activeKey = activeKey;
    align(activeKey);
  }, [activeKey, align]);

  const handles = React.useRef<Record<string, SquarePaneScrollHandle>>({});
  const topInset = headerHeight + tabsHeight;
  const minContentHeight = height + headerHeight;
  const handleFor = (key: string): SquarePaneScrollHandle => {
    const existing = handles.current[key];
    if (existing && existing.topInset === topInset && existing.minContentHeight === minContentHeight) return existing;
    const pane = paneFor(key);
    handles.current[key] = {
      tab: key, topInset, minContentHeight, scrollY: pane.scrollY, translateY: followHeader(pane.scrollY, headerHeight),
      attach: (scroller) => { pane.scroller = scroller; },
      // 列表换了一个（骨架屏 → 数据）：新的从 0 开始，页头收着就把它滚过去
      contentReady: () => {
        if (live.current.shift > 0 && pane.offset <= live.current.headerHeight + 1) pane.scroller?.scrollTo(live.current.shift, false);
      },
      reportOffset: (offset) => { pane.offset = offset; },
      beginDrag: () => { cancelSettle(); pane.dragging = true; pane.start = pane.offset; },
      endDrag: (offset) => { pane.dragging = false; pane.offset = offset; settleSoon(key); },
      beginMomentum: cancelSettle,
      endMomentum: (offset) => { pane.offset = offset; settle(key); },
    };
    return handles.current[key];
  };

  /** 手指按在页头上也能滑：把位移转给当前列表（页头不在列表里，原生滚动接不到） */
  const responder = React.useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) =>
      Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.5,
    onPanResponderGrant: () => {
      const pane = panes.current[live.current.activeKey];
      if (!pane) return;
      cancelSettle(); pane.dragging = true; pane.start = pane.offset;
    },
    onPanResponderMove: (_event, gesture) => {
      const pane = panes.current[live.current.activeKey];
      pane?.scroller?.scrollTo(Math.max(0, pane.start - gesture.dy), false);
    },
    onPanResponderEnd: (_event, gesture) => {
      const key = live.current.activeKey, pane = panes.current[key];
      if (!pane) return;
      pane.dragging = false;
      // 甩一下要有惯性
      if (live.current.animated && Math.abs(gesture.vy) > 0.3) pane.scroller?.scrollTo(Math.max(0, pane.start - gesture.dy - gesture.vy * 250), true);
      settleSoon(key);
    },
  })).current;

  const scrollY = paneFor(activeKey).scrollY;
  const translateY = React.useMemo(() => followHeader(scrollY, headerHeight), [scrollY, headerHeight]);

  return (
    <View testID={testID} style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}
      onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      {children((key, content) => (
        <SquarePaneScrollScope handle={handleFor(key)}>{content}</SquarePaneScrollScope>
      ))}
      <Animated.View testID="collapsing-overlay" style={{ position: 'absolute', top: 0, left: 0, right: 0,
        backgroundColor: theme.color['bg-canvas'].value, transform: [{ translateY }] }}>
        <View testID="collapsing-header"
          onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}
          accessibilityElementsHidden={collapsed} importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}>
          <View {...responder.panHandlers}>{header}</View>
        </View>
        <View testID="collapsing-tabs" onLayout={event => setTabsHeight(event.nativeEvent.layout.height)}>{tabs}</View>
      </Animated.View>
    </View>
  );
}
