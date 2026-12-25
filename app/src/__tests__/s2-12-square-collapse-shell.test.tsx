/**
 * 阶段4-03 · 广场收起与吸顶（外壳行为）
 *
 * 依据：A2-02b（上部收起、五 Tab 吸附在顶部安全区下）；
 *       展开规则按所有者 2026-12-24 裁决改为两态吸附：向下滚即收起，回到顶端即展开。
 *
 * 驱动方式：内容域不真滚，而是用 `SquarePaneScroll` 的句柄直接上报数字
 * （这正是阶段4-02 定的接缝）——所以这里断言的是"上报 → 收起"的因果，而不是手势。
 */
import * as React from 'react';
import { Animated } from 'react-native';
import { fireEvent, within, type RenderResult } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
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

/** 有上报能力的 pane（模拟跑腿：走 ListScreen，自动接上接缝） */
function mockReportingPane(tab: string) {
  return function ReportingPane() {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Pressable, View } = jest.requireActual<typeof import('react-native')>('react-native');
    const { useSquarePaneScroll } = jest.requireActual<
      typeof import('@/features/square/SquarePaneScroll')
    >('@/features/square/SquarePaneScroll');
    const handle = useSquarePaneScroll();
    return (
      <View testID={`pane-${tab}`}>
        <Pressable
          testID={`scroll-${tab}`}
          onPress={() => {
            handle?.beginDrag();
            handle?.reportOffset(mockScroll.y);
            handle?.endDrag(mockScroll.y);
          }}
        >
          <View />
        </Pressable>
        <Pressable testID={`drag-${tab}`} onPress={() => handle?.beginDrag()}>
          <View />
        </Pressable>
        <Pressable testID={`release-${tab}`} onPress={() => handle?.endDrag(mockScroll.y)}>
          <View />
        </Pressable>
        <Pressable testID={`offset-${tab}`} onPress={() => handle?.reportOffset(mockScroll.y)}>
          <View />
        </Pressable>
        <Pressable
          testID={`pull-${tab}`}
          onPress={() => {
            handle?.beginDrag();
            handle?.endDrag(0);
          }}
        >
          <View />
        </Pressable>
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
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    CampusFeed: ({ kind }: { kind: string }) => <View testID={`pane-${kind}`} />,
  };
});

const HEADER_HEIGHT = 200;
const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height } } });

/** 收起与否看动画目标值：动画本身由原生驱动，不在用例里等 */
let targets: number[] = [];
beforeEach(() => {
  targets = [];
  jest.spyOn(Animated, 'timing').mockImplementation((_value, config) => {
    targets.push(config.toValue as number);
    return { start: jest.fn(), stop: jest.fn(), reset: jest.fn() } as unknown as Animated.CompositeAnimation;
  });
});
afterEach(() => jest.restoreAllMocks());
const shift = () => targets[targets.length - 1];

async function renderMeasured(): Promise<RenderResult> {
  const view = await renderApp(<SquareHome tabBarHeight={60} />);
  await fireEvent(view.getByTestId('snap-header'), 'layout', layout(HEADER_HEIGHT));
  await fireEvent.press(view.getByTestId('top-tab-errand'));
  return view;
}
const scrollTo = async (view: RenderResult, y: number) => {
  mockScroll = { y };
  await fireEvent.press(view.getByTestId('offset-errand'));
};

describe('广场上部收起与 Tab 吸顶', () => {
  it('向下滚一点就整个收起，没有停在一半的值', async () => {
    const view = await renderMeasured();
    await scrollTo(view, 40);
    expect(shift()).toBe(-HEADER_HEIGHT);
    expect(targets.every(value => value === 0 || value === -HEADER_HEIGHT)).toBe(true);
  });

  it('中途反向滚保持收起，回到顶端即展开', async () => {
    const view = await renderMeasured();
    await scrollTo(view, 900);
    await scrollTo(view, 400);
    expect(shift()).toBe(-HEADER_HEIGHT);
    await scrollTo(view, 0);
    expect(shift()).toBe(0);
  });

  it('手指还按着时页头不动，松手才吸附（移动列表会让滚动位置弹回，页头抽搐）', async () => {
    const view = await renderMeasured();
    await fireEvent.press(view.getByTestId('drag-errand'));
    mockScroll = { y: 40 };
    await fireEvent.press(view.getByTestId('offset-errand'));
    expect(targets).not.toContain(-HEADER_HEIGHT);
    await fireEvent.press(view.getByTestId('release-errand'));
    expect(shift()).toBe(-HEADER_HEIGHT);
  });

  it('切到还在顶部的 Tab 时展开，免得收起后没东西可滚', async () => {
    const view = await renderMeasured();
    await scrollTo(view, 900);
    await fireEvent.press(view.getByTestId('top-tab-today'));
    expect(shift()).toBe(0);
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
