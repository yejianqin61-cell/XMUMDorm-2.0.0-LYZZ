/** Switch（C12）iOS 版：滑块完全交给系统（iOS 26 起是液态玻璃），只给开启色。约定同 `Switch.tsx`（安卓）。 */
import * as React from 'react';
import { Switch as RNSwitch, View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import type { SwitchProps } from './Switch';
import { Text } from './Text';

export type { SwitchProps };

export function Switch({ label, value, onValueChange, disabled = false, hint, style, testID }: SwitchProps): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space('space_3'), minHeight: theme.touchTarget }, style]}>
      <View style={{ flex: 1, gap: theme.space('space_1') }}>
        <Text role="body" colorToken={disabled ? 'text-disabled' : 'text-primary'}>{label}</Text>
        {hint ? <Text role="caption" colorToken="text-muted">{hint}</Text> : null}
      </View>
      <RNSwitch testID={testID} value={value} onValueChange={onValueChange} disabled={disabled} accessibilityLabel={label}
        accessibilityRole="switch" accessibilityState={{ checked: value, disabled }} trackColor={{ true: theme.color['action-primary'].value }} />
    </View>
  );
}
