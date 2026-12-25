/**
 * 阶段4-03 · 广场收起与吸顶（外壳行为）
 *
 * 依据：A2-02b（上部收起、五 Tab 吸附在顶部安全区下）；
 *       展开规则按所有者 2026-12-24 裁决改为两态吸附：向下滚即收起，回到顶端即展开。
 *
 * 驱动方式：内容域不真滚，用 `SquarePaneScroll` 的句柄上报手势，断言壳要求列表滚到哪。
 * 页头跟手由原生滚动事件驱动，不在这里测（真机 / 模拟器看）。
 */
import * as React from 'react';
import { fireEvent, waitFor, within, type RenderResult } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { SETTLE_DELAY } from '@/components/ui/SnapHeader';
import { SquareHome } from '@/features/square/SquareHome';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
  usePathname: () => '/',
}));

const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: { tab?: string } = {};
/** 由用例控制的"当前滚动位置" —— 上报句柄读它，模拟真实滚动 */
let mockScroll = { y: 0 };

/** 无上报能力的 pane（模拟今日/食堂：自持滚动容器，尚未接一行上报） */
function mockPlainPane(name: string) {
  return function PlainPane() {
    const React = jest.requireActual<typeof import('react')>('react');
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    return <View testID={`pane-${name}`} />;
  };
}

/** 有滚动容器的 pane：接上壳，把壳要求的滚动记下来 */
const mockScrolls: Record<string, number[]> = {};
function mockReportingPane(tab: string) {
  return function ReportingPane() {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Pressable, View } = jest.requireActual<typeof import('react-native')>('react-native');
    const { useSquarePaneScroll } = jest.requireActual<
      typeof import('@/features/square/SquarePaneScroll')
    >('@/features/square/SquarePaneScroll');
    const handle = useSquarePaneScroll();
    React.useEffect(() => {
      handle?.attach({ scrollTo: (y: number) => { (mockScrolls[tab] ??= []).push(y); handle.reportOffset(y); } });
    });
    return (
      <View testID={`pane-${tab}`}>
        <Pressable testID={`drag-${tab}`} onPress={() => { handle?.beginDrag(); handle?.reportOffset(mockScroll.y); }}><View /></Pressable>
        <Pressable testID={`release-${tab}`} onPress={() => handle?.endDrag(mockScroll.y)}><View /></Pressable>
        <Pressable testID={`momentum-${tab}`} onPress={() => { handle?.beginMomentum(); handle?.endMomentum(mockScroll.y); }}><View /></Pressable>
      </View>
    );
  };
}
jest.mock('@/features/square/TodayPane', () => ({ TodayPane: mockPlainPane('today') }));
jest.mock('@/features/square/CanteenHome', () => ({ CanteenHome: mockPlainPane('canteen') }));
jest.mock('@/features/errand/ErrandScreens', () => ({
  ErrandListScreen: mockReportingPane('errand'),
}));
jest.mock('@/features/campus/CampusScreens', () => {
  const panes = { confession: mockReportingPane('confession'), wall: mockReportingPane('wall') };
  return {
    CampusFeed: ({ kind }: { kind: 'confession' | 'wall' }) => {
      const Pane = panes[kind];
      return <Pane />;
    },
  };
});

const HEADER_HEIGHT = 200;
const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height } } });

beforeEach(() => { for (const key of Object.keys(mockScrolls)) delete mockScrolls[key]; });

async function renderMeasured(): Promise<RenderResult> {
  const view = await renderApp(<SquareHome tabBarHeight={60} />);
  await fireEvent(view.getByTestId('snap-header'), 'layout', layout(HEADER_HEIGHT));
  await fireEvent.press(view.getByTestId('top-tab-confession'));
  await fireEvent.press(view.getByTestId('top-tab-errand'));
  return view;
}
const swipe = async (view: RenderResult, from: number, to: number) => {
  mockScroll = { y: from };
  await fireEvent.press(view.getByTestId('drag-errand'));
  mockScroll = { y: to };
  await fireEvent.press(view.getByTestId('release-errand'));
};
const headerHidden = (view: RenderResult) =>
  view.getByTestId('snap-header', { includeHiddenElements: true }).props.accessibilityElementsHidden as boolean;

describe('广场上部收起与 Tab 吸顶', () => {
  it('手指还按着时壳不插手，列表自己滚自己的', async () => {
    const view = await renderMeasured();
    mockScroll = { y: 40 };
    await fireEvent.press(view.getByTestId('drag-errand'));
    await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY * 2));
    expect(mockScrolls.errand).toBeUndefined();
  });

  it('松手停稳后只落到两档：往下滑收起，往上滑展开', async () => {
    const view = await renderMeasured();
    await swipe(view, 0, 40);
    await waitFor(() => expect(mockScrolls.errand).toEqual([HEADER_HEIGHT]));
    expect(headerHidden(view)).toBe(true);
    await swipe(view, HEADER_HEIGHT, 90);
    await waitFor(() => expect(mockScrolls.errand).toEqual([HEADER_HEIGHT, 0]));
    expect(headerHidden(view)).toBe(false);
  });

  it('滚过页头之后不再移动列表', async () => {
    const view = await renderMeasured();
    await swipe(view, 0, 300);
    mockScroll = { y: 900 };
    await fireEvent.press(view.getByTestId('momentum-errand'));
    await waitFor(() => expect(headerHidden(view)).toBe(true));
    expect(mockScrolls.errand).toBeUndefined();
  });

  it('其他 Tab 跟着同一档，切过去页头不跳', async () => {
    const view = await renderMeasured();
    await swipe(view, 0, 40);
    await waitFor(() => expect(mockScrolls.confession).toEqual([HEADER_HEIGHT]));
    await fireEvent.press(view.getByTestId('top-tab-confession'));
    expect(headerHidden(view)).toBe(true);
    // 收起时才第一次打开的页也直接按收起画
    await fireEvent.press(view.getByTestId('top-tab-wall'));
    expect(mockScrolls.wall ?? []).not.toContain(0);
    expect(headerHidden(view)).toBe(true);
  });

  it('只有一个 Tab 条，品牌头与它同在吸附列里', async () => {
    const view = await renderMeasured();
    expect(view.getAllByTestId('square-module-tabs')).toHaveLength(1);
    expect(within(view.getByTestId('square-snap')).getByTestId('square-module-tabs')).toBeTruthy();
    for (const key of ['today', 'confession', 'wall', 'canteen', 'errand']) {
      expect(view.getByTestId(`top-tab-${key}`)).toBeTruthy();
    }
  });
});
