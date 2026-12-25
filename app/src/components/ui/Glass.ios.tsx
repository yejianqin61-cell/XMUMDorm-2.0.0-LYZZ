/**
 * Glass（仅 iOS）—— 系统液态玻璃容器。iOS 26 起由系统绘制；更早的系统退回实色底。
 * 只给浮在内容之上的操作件用，不铺内容卡片。
 */
import * as React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';

import { useTheme } from '@/design-system/theme';
import type { DarkColorTokenName } from '@/design-system/tokens';

export const supportsGlass = (): boolean => isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export type GlassProps = {
  /** 给玻璃染色（主按钮的黄）；不给就是无色玻璃 */
  tint?: DarkColorTokenName;
  /** 旧系统上的实色底 */
  fallback: DarkColorTokenName;
  /** 按下时由系统给出回弹与高光 */
  interactive?: boolean;
  /** 停用态不画玻璃：系统不支持在半透明父级里渲染它 */
  flat?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  testID?: string;
};

export function Glass({ tint, fallback, interactive = false, flat = false, style, children, testID }: GlassProps): React.ReactElement {
  const theme = useTheme();
  if (flat || !supportsGlass()) {
    return <View testID={testID} style={[{ backgroundColor: theme.color[fallback].value }, style]}>{children}</View>;
  }
  return (
    <GlassView testID={testID} glassEffectStyle="regular" colorScheme={theme.scheme} isInteractive={interactive}
      tintColor={tint ? theme.color[tint].value : undefined} style={style}>
      {children}
    </GlassView>
  );
}

/** 顶栏里的图标按钮各自带一枚玻璃圆底；页面内容里的不带 */
export const GlassBarContext = React.createContext(false);
