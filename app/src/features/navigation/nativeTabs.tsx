/**
 * 原生底栏适配层（R2 结论的落地）
 *
 * **选定的路径 (a)：`expo-router/unstable-native-tabs`**（已核实：57 线存在；稳定入口
 * `expo-router/native-tabs` 要等 58 → 选后者等于弃用 SDK 57）。
 * ⚠️ **v1.6 已升到 SDK 58**：实测 `expo-router@58.0.34` 的 `exports` **已同时提供稳定的 `./native-tabs`
 *    与 `./unstable-native-tabs`**（2026-12-07）→ 本文件与 p0-05 守卫**仍停在 unstable 入口**；
 *    **是否切到稳定入口属导航壳改动，须所有者拍板 + 真机复核（TODO TD-31），不得顺手改。**
 *
 * 四个导航格（仿 X）：`unlabeled` 不画字、`disableIndicator` 不画胶囊，选中靠实心图标。
 *
 * ⛔ 任何情况下**不得**退回自绘 Tab 栏（宪法 4.3）。
 */

import { tapFeedback } from '@/shared/haptics';
import * as React from 'react';
import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useTheme } from '@/design-system/theme';

import { TAB_DEFINITIONS, type TabKey } from './tabConfig';

export type NativeTabBarProps = {
  /** 已取好的词条（⛔ 不在本层取词：取词依赖 Provider，放在布局层更清楚，也便于测试） */
  labels: Record<TabKey, string>;
  /** 未读真源；只显示在消息格，⛔ 不回退成顶栏第二入口。 */
  unreadCount: number;
};

export function NativeTabBar({ labels, unreadCount }: NativeTabBarProps): React.ReactElement {
  const theme = useTheme();
  const tint = theme.color['text-primary'].value;

  return (
    <NativeTabs
      backgroundColor={theme.color['bg-surface'].value}
      iconColor={{ default: tint, selected: tint }}
      labelVisibilityMode="unlabeled"
      disableIndicator
    >
      {TAB_DEFINITIONS.map((tab) => (
        <NativeTabs.Trigger
          key={tab.key}
          name={tab.route}
          accessibilityLabel={labels[tab.key]}
          listeners={{ tabPress: () => tapFeedback('select') }}
        >
          <NativeTabs.Trigger.Icon src={tab.icon} />
          {tab.key === 'mailbox' && unreadCount > 0 ? (
            <NativeTabs.Trigger.Badge>{String(unreadCount)}</NativeTabs.Trigger.Badge>
          ) : null}
          {/* 不画字，但保留文字：读屏靠它 */}
          <NativeTabs.Trigger.Label>{labels[tab.key]}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
