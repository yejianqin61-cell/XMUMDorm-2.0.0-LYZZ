/**
 * iOS 的底栏接缝：底栏是系统原生的，缩小与展开由系统负责，这里只提供内容末尾要让出的高度。
 * 对外接口同 `tabBarState.ts`（安卓的悬浮胶囊），两边互不引用。
 */
import * as React from 'react';

/** 系统底栏的标准高度（pt），不含安全区 */
export const TAB_BAR_HEIGHT = 49;

export const TabBarScope = React.createContext(false);
/** 安全区底边，由底栏布局给出 */
export const TabBarInset = React.createContext(0);

export function useTabBar(): { inTabs: boolean; minimized: boolean; bottom: number; clearance: number } {
  const inTabs = React.useContext(TabBarScope);
  const bottom = React.useContext(TabBarInset);
  return { inTabs, minimized: false, bottom, clearance: inTabs ? bottom + TAB_BAR_HEIGHT : 0 };
}

const ignoreOffset = (): void => undefined;

export function useTabBarScroll(): { clearance: number; onScrollOffset: (offsetY: number) => void } {
  return { clearance: useTabBar().clearance, onScrollOffset: ignoreOffset };
}
