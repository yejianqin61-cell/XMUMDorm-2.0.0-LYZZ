/**
 * 悬浮胶囊底栏（宪法 v1.8，所有者 2026-12-24）：四个图标，选中的小胶囊滑过去；
 * 页面往下滚时缩成只剩当前图标的一颗。
 */
import * as React from 'react';
import { Image, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { Badge } from '@/components/ui/Badge';
import { Pressable } from '@/components/ui/Pressable';
import { useTheme } from '@/design-system/theme';
import { tapFeedback } from '@/shared/haptics';

import { CAPSULE_GAP, CAPSULE_HEIGHT, setTabBarState, useTabBar } from './tabBarState';
import { TAB_DEFINITIONS, type TabKey } from './tabConfig';

const MAX_WIDTH = 340;
const INSET = 6;

export type CapsuleTabBarProps = {
  /** 当前选中的路由名 */
  activeRoute: string;
  onSelect: (route: string) => void;
  labels: Record<TabKey, string>;
  unreadCount: number;
  /** 安全区底边（由导航器传入，本组件不自己读 insets） */
  insetBottom: number;
};

export function CapsuleTabBar({ activeRoute, onSelect, labels, unreadCount, insetBottom }: CapsuleTabBarProps): React.ReactElement {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { minimized } = useTabBar();
  const bottom = insetBottom + CAPSULE_GAP;
  const full = Math.min(width - theme.space('space_4') * 2, MAX_WIDTH);
  const item = (full - INSET * 2) / TAB_DEFINITIONS.length;
  const small = CAPSULE_HEIGHT;
  const index = Math.max(0, TAB_DEFINITIONS.findIndex((tab) => tab.route === activeRoute));

  React.useEffect(() => { setTabBarState({ bottom }); }, [bottom]);
  // 换栏目一律展开
  React.useEffect(() => { setTabBarState({ minimized: false }); }, [activeRoute]);

  const capsule = useSharedValue(full);
  const slide = useSharedValue(index * item);
  const pillWidth = useSharedValue(item);
  React.useEffect(() => {
    const move = (value: number) => (theme.reduceMotion ? value : withSpring(value, { damping: 18, stiffness: 220 }));
    capsule.value = theme.reduceMotion ? (minimized ? small : full) : withTiming(minimized ? small : full, { duration: 240 });
    slide.value = move(minimized ? 0 : index * item);
    pillWidth.value = theme.reduceMotion ? (minimized ? small - INSET * 2 : item) : withTiming(minimized ? small - INSET * 2 : item, { duration: 240 });
  }, [minimized, index, item, full, small, theme.reduceMotion, capsule, slide, pillWidth]);
  const capsuleStyle = useAnimatedStyle(() => ({ width: capsule.value }));
  const pillStyle = useAnimatedStyle(() => ({ width: pillWidth.value, transform: [{ translateX: slide.value }] }));

  const iconSize = theme.space('space_6');
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: theme.space('space_4'), bottom }}>
      <Animated.View testID="capsule-tab-bar" accessibilityRole="tablist" style={[capsuleStyle, {
        height: CAPSULE_HEIGHT, borderRadius: CAPSULE_HEIGHT / 2, overflow: 'hidden', flexDirection: 'row', padding: INSET - 1,
        backgroundColor: theme.color['bg-surface'].value, borderWidth: theme.borderWidth('border_width_hairline'),
        borderColor: theme.color['border-default'].value, elevation: 8,
      }]}>
        <Animated.View style={[pillStyle, {
          position: 'absolute', left: INSET - 1, top: INSET - 1, height: CAPSULE_HEIGHT - INSET * 2, borderRadius: CAPSULE_HEIGHT / 2,
          backgroundColor: theme.color['border-subtle'].value,
        }]} />
        {TAB_DEFINITIONS.map((tab, i) => {
          const selected = i === index;
          if (minimized && !selected) return null;
          const count = tab.key === 'mailbox' ? unreadCount : 0;
          return (
            <Pressable key={tab.key} testID={`tab-${tab.key}`} accessibilityRole="tab" accessibilityLabel={labels[tab.key]}
              accessibilityState={{ selected }}
              onPress={() => {
                tapFeedback('select');
                // 缩小状态下点一下只展开
                if (minimized) setTabBarState({ minimized: false });
                else onSelect(tab.route);
              }}
              style={{ width: minimized ? small - INSET * 2 : item, height: CAPSULE_HEIGHT - INSET * 2, alignItems: 'center', justifyContent: 'center' }}>
              <Image source={selected ? tab.icon.selected : tab.icon.default}
                style={{ width: iconSize, height: iconSize, tintColor: theme.color['text-primary'].value }} />
              {count > 0 ? <View style={{ position: 'absolute', top: 0, right: theme.space('space_3') }}><Badge text={String(count)} tone="brand" /></View> : null}
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
}
