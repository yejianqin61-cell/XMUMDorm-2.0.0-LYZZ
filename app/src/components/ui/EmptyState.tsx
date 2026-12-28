/**
 * EmptyState（T01）—— 空态，**分四类**（组件定义 §2.4；宪法 10.2）
 *
 * 四类不是装饰性区分，而是**用户处境不同、下一步不同**：
 *   - `firstRun`：从没有过内容 → 引导**首次动作**（"发布第一条"）
 *   - `noResult`：有内容但筛选/搜索没命中 → 提供**放宽条件**（"清除筛选"）
 *   - `signin`：登录后才有 → 去登录
 *   - `broken`：本该有但坏了 → 提供**修复入口**（"重新加载"）
 *
 * 没有数据 ≠ 出错（所有者 2026-12-25）：不用带叉的图标，也不放「刷新 / 重试」。
 * 没有真正的下一步就不给按钮；要刷新，空页面本身能下拉。
 *
 * ⛔ **只给一个动作**（宪法 10.4：一个错误/空态只给一个主行动）。
 *    因此 `actionLabel` / `onAction` 是**单个**，不是数组 —— 想给两个动作就得改这里的类型，
 *    那正是我们希望被拦住的地方。
 * ⛔ 组件内**不写任何文案**：标题与动作都由页面用词条传入（i18n 的唯一出处是页面/词条表）。
 */

import * as React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import PackageOpen from 'lucide-react-native/icons/package-open';
import Search from 'lucide-react-native/icons/search';
import LogIn from 'lucide-react-native/icons/log-in';
import CircleAlert from 'lucide-react-native/icons/circle-alert';

import { useTheme } from '@/design-system/theme';
import { Button } from './Button';
import { Icon, type IconComponent } from './Icon';
import { Text } from './Text';

export type EmptyKind = 'firstRun' | 'noResult' | 'signin' | 'broken';

/** 三类空态各自的图标（第 1 层；语义不同 → 图标不同，⛔ 不用同一个图标糊过去） */
export const EMPTY_ICON: Record<EmptyKind, IconComponent> = {
  firstRun: PackageOpen,
  // ⛔ 不用带叉的图标：没有数据不是出错（所有者 2026-12-25）
  noResult: Search,
  signin: LogIn,
  broken: CircleAlert,
};

export type EmptyStateProps = {
  kind: EmptyKind;
  /** 一句话说明（≤12 汉字，§3.6） */
  title: string;
  /** 可选补充（≤30 汉字）；⛔ 不写说明性旁白 */
  description?: string;
  /** 唯一的动作（动词开头，≤6 汉字） */
  /** 本页内容的图标（快讯 → 报纸）；不给就用按 `kind` 选的 */
  icon?: IconComponent;
  /** 插图位：不给就用图标 */
  illustration?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function EmptyState({
  kind,
  title,
  description,
  icon,
  illustration,
  actionLabel,
  onAction,
  style,
  testID,
}: EmptyStateProps): React.ReactElement {
  const theme = useTheme();

  return (
    <View
      testID={testID}
      style={[
        {
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.space('space_3'),
          padding: theme.space('space_6'),
        },
        style,
      ]}
    >
      {/* 空态图标：装饰性（语义由 title 表达）→ 不进无障碍树 */}
      {/* 插图位（issue 218）：全站同一块圆形底托；页面可用 `illustration` 换成自己的图 */}
      <View testID={testID ? `${testID}-art` : undefined}>
        {illustration ?? (
          <View
            style={{
              width: theme.space('space_12') * 2,
              height: theme.space('space_12') * 2,
              borderRadius: theme.radius('radius_full'),
              backgroundColor: theme.color['bg-sunken'].value,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon source={icon ?? EMPTY_ICON[kind]} size="hero" tint="secondary" />
          </View>
        )}
      </View>
      <Text role="headline" emphasis="strong" colorToken="text-primary" align="center">
        {title}
      </Text>
      {description ? (
        <Text role="body" colorToken="text-secondary" align="center">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? <Button label={actionLabel} variant="primary" onPress={onAction} /> : null}
    </View>
  );
}
