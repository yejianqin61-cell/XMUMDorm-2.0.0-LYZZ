/**
 * 吸顶页头：页头和标签条悬浮在内容上方，**跟着当前列表的滚动位置走**。
 *
 * 为什么不再抖：滚动位置由原生事件直接写进 `scrollY`，页头只是它的一比一映射，
 * 列表自己从头到尾不被移动、不改尺寸。旧做法是用动画去挪整列（含正在滚的列表），
 * 手指底下的内容一动，安卓就把它当成反向滑动，于是来回弹。
 *
 * 停稳后只有两种样子（⛔ 不停在一半）：松手且没有惯性了，才滚到「展开」或「收起」。
 */
import * as React from 'react';
import { Animated, PanResponder, View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { SquarePaneScrollScope, type PaneScroller, type SquarePaneScrollHandle } from '@/features/square/SquarePaneScroll';

/** 朝一个方向滑过这个距离（dp）才换档，轻碰会回到原来的样子 */
export const SNAP_THRESHOLD = 12;
/** 松手后等这么久没有惯性，就算停稳 */
export const SETTLE_DELAY = 60;

/**
 * 停在 `offset` 时该落到哪（`null` = 不用动）。`start` = 这次手势开始时的位置。
 * 往下滑 → 收起；往上滑 → 展开；没滑够阈值 → 回到开始时那一档。
 */
export function settleTarget(offset: number, start: number, headerHeight: number): number | null {
  // 布局高度可能带小数，差 1dp 以内都算已经到位
  if (headerHeight <= 0 || offset <= 1 || offset >= headerHeight - 1) return null;
  const moved = offset - start;
  if (moved > SNAP_THRESHOLD) return headerHeight;
  if (moved < -SNAP_THRESHOLD) return 0;
  return start >= headerHeight / 2 ? headerHeight : 0;
}

/** 滚动位置 → 页头位移：一比一，滚过一个页头就停 */
function followHeader(scrollY: Animated.Value, headerHeight: number): Animated.AnimatedInterpolation<number> | number {
  return headerHeight > 0
    ? scrollY.interpolate({ inputRange: [0, headerHeight], outputRange: [0, -headerHeight], extrapolate: 'clamp' })
    : 0;
}

export type SnapHeaderProps = {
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

export function SnapHeader({ header, tabs, activeKey, children, testID }: SnapHeaderProps): React.ReactElement {
  const theme = useTheme();
  const [height, setHeight] = React.useState(0);
  const [headerHeight, setHeaderHeight] = React.useState(0);
  const [tabsHeight, setTabsHeight] = React.useState(0);
  const [collapsed, setCollapsed] = React.useState(false);
  const live = React.useRef({ activeKey, headerHeight, collapsed, animated: true });
  live.current.headerHeight = headerHeight;
  live.current.animated = !theme.reduceMotion;

  const panes = React.useRef<Record<string, Pane>>({});
  const paneFor = (key: string): Pane => (panes.current[key] ??= {
    // 收起时才第一次打开的页：直接按收起画，不先弹出页头
    scrollY: new Animated.Value(live.current.collapsed ? live.current.headerHeight : 0),
    offset: live.current.collapsed ? live.current.headerHeight : 0,
    start: 0, dragging: false, scroller: null,
  });

  /** 其余各页跟当前页同一档：收起 → 至少滚过页头；展开 → 回到顶 */
  const align = React.useCallback((key: string) => {
    const pane = panes.current[key];
    if (!pane) return;
    const { collapsed: hidden, headerHeight: full } = live.current;
    const wanted = hidden ? Math.max(pane.offset, full) : 0;
    if (Math.abs(pane.offset - wanted) > 1) pane.scroller?.scrollTo(wanted, false);
  }, []);

  const mark = React.useCallback((hidden: boolean) => {
    if (live.current.collapsed !== hidden) { live.current.collapsed = hidden; setCollapsed(hidden); }
    for (const key of Object.keys(panes.current)) if (key !== live.current.activeKey) align(key);
  }, [align]);

  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelSettle = React.useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  React.useEffect(() => cancelSettle, [cancelSettle]);

  const settle = React.useCallback((key: string) => {
    cancelSettle();
    const pane = panes.current[key];
    if (!pane || pane.dragging || key !== live.current.activeKey) return;
    const target = settleTarget(pane.offset, pane.start, live.current.headerHeight);
    if (target !== null) pane.scroller?.scrollTo(target, live.current.animated);
    mark((target ?? pane.offset) >= live.current.headerHeight - 1 && live.current.headerHeight > 0);
  }, [cancelSettle, mark]);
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
        if (live.current.collapsed && live.current.headerHeight > 0 && pane.offset <= live.current.headerHeight + 1) {
          pane.scroller?.scrollTo(live.current.headerHeight, false);
        }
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
    onPanResponderEnd: () => {
      const key = live.current.activeKey, pane = panes.current[key];
      if (!pane) return;
      pane.dragging = false; settleSoon(key);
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
      <Animated.View testID="snap-overlay" style={{ position: 'absolute', top: 0, left: 0, right: 0,
        backgroundColor: theme.color['bg-canvas'].value, transform: [{ translateY }] }}>
        <View testID="snap-header"
          onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}
          accessibilityElementsHidden={collapsed} importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}>
          <View {...responder.panHandlers}>{header}</View>
        </View>
        <View testID="snap-tabs" onLayout={event => setTabsHeight(event.nativeEvent.layout.height)}>{tabs}</View>
      </Animated.View>
    </View>
  );
}
