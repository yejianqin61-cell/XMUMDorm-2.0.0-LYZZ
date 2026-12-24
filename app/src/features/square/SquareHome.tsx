import * as React from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '@/components/ui/Screen';
import { TopTabStrip } from '@/components/ui/TopTabStrip';
import { SQUARE_TABS } from '@/features/navigation/secondaryTabs';
import { CampusFeed } from '@/features/campus/CampusScreens';
import { ErrandListScreen } from '@/features/errand/ErrandScreens';
import { CanteenHome } from './CanteenHome';
import { SquareBrandHeader } from './SquareBrandHeader';
import { TodayPane } from './TodayPane';
import { PublishFab } from '@/features/publish/PublishFab';
import { SnapHeader } from '@/components/ui/SnapHeader';

/**
 * ⚠️ 集合来自 `secondaryTabs.ts` 的**唯一真源**（`SQUARE_TABS`），⛔ 不在这里再写一份。
 * 旧实现把 7 个模块硬编码在本文件里，与注册表的 2 项形成"两份定义"（P0-1）。
 *
 * 2026-10-18 所有者裁决：Tab 集合收敛为「今日 / 树洞 / 万能墙 / 食堂 / 跑腿」；
 * 校园攻略 / 二手 / 社团改由品牌头下方的 4 个模块入口直达独立页面（不再占 Tab）。
 *
 * 2026-12-24 所有者裁决：原"按滚动位置线性收起"停在一半、发黏，改为 `SnapHeader`
 * （只有展开 / 收起两态；回到顶端即展开）。内容域仍只通过 `SquarePaneScroll` 上报数字。
 */
const TABS = SQUARE_TABS;
type HomeTab = (typeof SQUARE_TABS)[number]['key'];

/** 打开 App（无 `?tab=` 参数）固定落到「今日」（所有者 2026-10-18 指令）。 */
const DEFAULT_TAB: HomeTab = 'today';

function readTab(value: unknown): HomeTab {
  return TABS.find(tab => tab.key === value)?.key ?? DEFAULT_TAB;
}

/** 所有者 2026-10-12 指定：首页模块同页切换，并允许内容横滑。 */
export function SquareHome({ tabBarHeight }: { tabBarHeight: number }): React.ReactElement {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const router = useRouter();
  const initialTab = readTab(tab);
  const [routeTab, setRouteTab] = React.useState(initialTab);
  const [selected, setSelected] = React.useState<HomeTab>(initialTab);
  const [visited, setVisited] = React.useState<ReadonlySet<HomeTab>>(() => new Set([initialTab]));
  const [width, setWidth] = React.useState(0);
  const pager = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const dragging = React.useRef(false);
  const selectedIndex = TABS.findIndex(item => item.key === selected);

  /* ───────────────────────────── 二级 Tab / 横滑 ───────────────────────────── */

  const remember = React.useCallback((keys: readonly HomeTab[]) => {
    setVisited(current => keys.every(key => current.has(key)) ? current : new Set([...current, ...keys]));
  }, []);

  // 外部深链接改变时同步选中项，在渲染子模块前完成，避免显示上一模块一帧。
  if (routeTab !== initialTab) {
    setRouteTab(initialTab);
    remember([initialTab]);
    setSelected(initialTab);
  }
  React.useEffect(() => { dragging.current = false; }, [initialTab]);

  const alignPage = React.useCallback(() => {
    if (width > 0 && !dragging.current) {
      // 点击直接切换，避免跨多个模块的整页动画；原生分页处理用户横滑。
      pager.current?.scrollTo({ x: selectedIndex * width, animated: false });
    }
  }, [selectedIndex, width]);
  React.useEffect(alignPage, [alignPage]);

  const select = (key: HomeTab) => {
    remember([key]);
    setSelected(key);
    if (key !== selected) router.setParams({ tab: key });
  };
  const finishSwipe = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!dragging.current || width <= 0) return;
    dragging.current = false;
    const index = Math.max(0, Math.min(TABS.length - 1, Math.round(event.nativeEvent.contentOffset.x / width)));
    select(TABS[index].key);
    pager.current?.scrollTo({ x: index * width, animated: false });
  };

  /* ───────────────────────────── 渲染 ───────────────────────────── */

  return (
    <Screen testID="screen-square" topMode="topbar" bottomMode="tabbar" tabBarHeight={tabBarHeight}>
      <View style={{ flex: 1, minHeight: 0 }}>
      <SnapHeader testID="square-snap" header={<SquareBrandHeader />} activeKey={selected}>
        {(renderPane) => (
          <>
            {/* 吸顶：整列上移一个品牌头后，Tab 条停在顶部安全区下沿 */}
            <TopTabStrip testID="square-module-tabs" tabs={TABS} selectedKey={selected} onSelect={key => {
              dragging.current = false;
              select(readTab(key));
            }} />
      <View testID="square-module-viewport" style={{ flex: 1, minHeight: 0 }} onLayout={event => {
        const nextWidth = event.nativeEvent.layout.width;
        if (nextWidth > 0) {
          dragging.current = false;
          setWidth(nextWidth);
        }
      }}>
        <ScrollView
          ref={pager}
          testID="square-module-pager"
          horizontal
          pagingEnabled
          nestedScrollEnabled
          directionalLockEnabled
          showsHorizontalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          scrollEnabled={width > 0}
          style={{ flex: 1 }}
          contentContainerStyle={{ alignItems: 'stretch' }}
          onContentSizeChange={alignPage}
          onScrollBeginDrag={() => { dragging.current = true; }}
          onScroll={event => {
            if (!dragging.current || width <= 0) return;
            const position = event.nativeEvent.contentOffset.x / width;
            const keys = [Math.floor(position), Math.ceil(position)]
              .filter(index => index >= 0 && index < TABS.length)
              .map(index => TABS[index].key);
            // 手指拖到邻页时加载它，避免松手后才出现内容；其余模块仍按需加载。
            remember(keys);
          }}
          scrollEventThrottle={16}
          onScrollEndDrag={event => {
            if (event.nativeEvent.velocity?.x === 0) finishSwipe(event);
          }}
          onMomentumScrollEnd={finishSwipe}
        >
          {TABS.map(item => (
            <View
              key={item.key}
              testID={`square-pane-${item.key}`}
              style={{ width, flexShrink: 0, minHeight: 0 }}
              accessibilityElementsHidden={item.key !== selected}
              importantForAccessibility={item.key === selected ? 'auto' : 'no-hide-descendants'}
            >
              {visited.has(item.key) ? (
                renderPane(item.key, <ModuleContent tab={item.key} />)
              ) : null}
            </View>
          ))}
        </ScrollView>
      </View>
          </>
        )}
      </SnapHeader>
      {/* 发布按钮固定在可视区，不随整列移动 */}
      <PublishFab />
      </View>
    </Screen>
  );
}

/**
 * ⚠️ 必须 `memo`：壳在收起 / 展开和切 Tab 时重渲染，未 memo 时 5 个 pane 会跟着重渲染
 * （列表、图片、输入状态全部白算）——收敛后只有"内容真的变了"才重渲染。
 */
const ModuleContent = React.memo(function ModuleContent({
  tab,
}: {
  tab: HomeTab;
}): React.ReactElement {
  switch (tab) {
    case 'today': return <TodayPane />;
    case 'canteen': return <CanteenHome embedded />;
    case 'errand': return <ErrandListScreen embedded />;
    // 树洞 / 万能墙：模块入口统一由 `CampusFeed` 决定（⛔ 不再有第二个搜索入口/发布入口）
    default: return <CampusFeed kind={tab} />;
  }
});
