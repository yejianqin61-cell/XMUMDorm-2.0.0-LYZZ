/**
 * SquarePaneScroll —— 页头壳（`CollapsingHeader`）与内容 pane 之间的**唯一**滚动接缝。
 *
 * pane 不知道页头长什么样，只做三件事：
 *   1. 内容顶部留出 `topInset`（页头 + 标签条悬浮在上面）；
 *   2. 把滚动位置**原生直连**到 `scrollY`（页头跟着它走，不经过 JS，所以不会抖）；
 *   3. 上报手势边界，停稳后由壳让其他页对齐。
 * 三件事都在 `PaneScrollView` 里做完，页面直接用它当滚动容器即可。
 *
 * ⚠️ 不在页头壳里时 `useSquarePaneScroll()` 返回 `null`（正常情况），`PaneScrollView` 就是普通 ScrollView。
 */

import * as React from 'react';
import { Animated, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';

import { useTheme } from '@/design-system/theme';

export type PaneScroller = { scrollTo: (y: number, animated: boolean) => void };

export type SquarePaneScrollHandle = {
  tab: string;
  /** 悬浮的页头 + 标签条占的高度 */
  topInset: number;
  /** 内容最少要这么高，否则短列表滚不动、页头收不起来 */
  minContentHeight: number;
  /** 本页滚动位置，由原生滚动事件直接写入 */
  scrollY: Animated.Value;
  /** 页头当前的位移（由 `scrollY` 映射而来） */
  translateY: Animated.AnimatedInterpolation<number> | number;
  attach: (scroller: PaneScroller | null) => void;
  /** 内容已排版、可以滚动：新挂上的列表要对齐页头当前的状态 */
  contentReady: () => void;
  reportOffset: (offsetY: number) => void;
  beginDrag: () => void;
  endDrag: (offsetY: number) => void;
  /** 惯性开始 / 结束 */
  beginMomentum: () => void;
  endMomentum: (offsetY: number) => void;
};

const SquarePaneScrollContext = React.createContext<SquarePaneScrollHandle | null>(null);

/** ⚠️ 返回 `null` 是正常情况（不在页头壳里），不是错误。 */
export function useSquarePaneScroll(): SquarePaneScrollHandle | null {
  return React.useContext(SquarePaneScrollContext);
}

export function SquarePaneScrollScope({ handle, children }: {
  handle: SquarePaneScrollHandle;
  children: React.ReactNode;
}): React.ReactElement {
  return <SquarePaneScrollContext.Provider value={handle}>{children}</SquarePaneScrollContext.Provider>;
}

/** 钉在标签条下面、和它一起移动的内容（树洞搜索框）。列表自动多让出它的高度。 */
export function PanePinned({ pinned, children }: { pinned: React.ReactNode; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  const pane = useSquarePaneScroll();
  const [height, setHeight] = React.useState(0);
  const inner = React.useMemo(() => (pane ? { ...pane, topInset: pane.topInset + height } : null), [pane, height]);
  if (pane === null || inner === null) return <>{pinned}{children}</>;
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <SquarePaneScrollScope handle={inner}>{children}</SquarePaneScrollScope>
      <Animated.View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        style={{ position: 'absolute', top: pane.topInset, left: 0, right: 0,
          backgroundColor: theme.color['bg-canvas'].value, transform: [{ translateY: pane.translateY }] }}>
        {pinned}
      </Animated.View>
    </View>
  );
}

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
type ScrollRef = React.ComponentRef<typeof ScrollView>;

/** 滚动容器。`ListScreen` 把它当列表的 `renderScrollComponent`。 */
export const PaneScrollView = React.forwardRef<ScrollRef, ScrollViewProps>(function PaneScrollView(props, forwarded) {
  const pane = useSquarePaneScroll();
  return pane === null
    ? <ScrollView {...props} ref={forwarded} />
    : <ConnectedScrollView {...props} pane={pane} forwarded={forwarded} />;
});

function ConnectedScrollView({ pane, forwarded, contentContainerStyle, ...props }: ScrollViewProps & {
  pane: SquarePaneScrollHandle;
  forwarded: React.ForwardedRef<ScrollRef>;
}): React.ReactElement {
  const latest = React.useRef({ pane, props });
  React.useLayoutEffect(() => { latest.current = { pane, props }; });
  const setRef = React.useCallback((node: ScrollRef | null) => {
    latest.current.pane.attach(node ? { scrollTo: (y, animated) => node.scrollTo?.({ y, animated }) } : null);
    if (typeof forwarded === 'function') forwarded(node);
    else if (forwarded) forwarded.current = node;
  }, [forwarded]);
  const onScroll = React.useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: pane.scrollY } } }],
    {
      useNativeDriver: true,
      listener: (event: ScrollEvent) => {
        latest.current.pane.reportOffset(event.nativeEvent.contentOffset.y);
        (latest.current.props.onScroll as ((value: ScrollEvent) => void) | undefined)?.(event);
      },
    }
  ), [pane.scrollY]);
  return (
    <Animated.ScrollView
      nestedScrollEnabled
      contentInsetAdjustmentBehavior="never"
      {...props}
      ref={setRef}
      scrollEventThrottle={16}
      contentContainerStyle={[contentContainerStyle, { minHeight: pane.minContentHeight }]}
      onScroll={onScroll}
      onContentSizeChange={(width, height) => {
        props.onContentSizeChange?.(width, height);
        pane.contentReady();
      }}
      onScrollBeginDrag={(event) => { props.onScrollBeginDrag?.(event); pane.beginDrag(); }}
      onScrollEndDrag={(event) => { props.onScrollEndDrag?.(event); pane.endDrag(event.nativeEvent.contentOffset.y); }}
      onMomentumScrollBegin={(event) => { props.onMomentumScrollBegin?.(event); pane.beginMomentum(); }}
      onMomentumScrollEnd={(event) => { props.onMomentumScrollEnd?.(event); pane.endMomentum(event.nativeEvent.contentOffset.y); }}
    />
  );
}
