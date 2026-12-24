/**
 * 悬浮胶囊底栏与页面之间的唯一接缝：往下滚缩小、往上滚或回到顶部展开。
 * 页面只上报滚动位置；不在底栏里的页面（`TabBarScope` 之外）一切为 0 / 空操作。
 */
import * as React from 'react';

/** 胶囊高度（dp）与离安全区的间距 */
export const CAPSULE_HEIGHT = 62;
export const CAPSULE_GAP = 12;

type State = { minimized: boolean; bottom: number };

let state: State = { minimized: false, bottom: CAPSULE_GAP };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const get = () => state;

export function setTabBarState(next: Partial<State>): void {
  const merged = { ...state, ...next };
  if (merged.minimized === state.minimized && merged.bottom === state.bottom) return;
  state = merged;
  listeners.forEach((listener) => listener());
}

export const TabBarScope = React.createContext(false);

export function useTabBar(): { inTabs: boolean; minimized: boolean; bottom: number; clearance: number } {
  const inTabs = React.useContext(TabBarScope);
  const current = React.useSyncExternalStore(subscribe, get, get);
  return { inTabs, minimized: current.minimized, bottom: current.bottom, clearance: inTabs ? current.bottom + CAPSULE_HEIGHT : 0 };
}

/** 滚动容器用：`clearance` 垫在内容末尾，`onScrollOffset` 上报纵向位置。 */
export function useTabBarScroll(): { clearance: number; onScrollOffset: (offsetY: number) => void } {
  const { inTabs, clearance } = useTabBar();
  const last = React.useRef(0);
  const onScrollOffset = React.useCallback((offsetY: number) => {
    if (!inTabs) return;
    const delta = offsetY - last.current;
    if (offsetY <= 40) setTabBarState({ minimized: false });
    else if (Math.abs(delta) > 6) setTabBarState({ minimized: delta > 0 });
    else return;
    last.current = offsetY;
  }, [inTabs]);
  return { clearance, onScrollOffset };
}
