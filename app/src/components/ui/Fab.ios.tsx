/** Fab iOS 版：黄色液态玻璃圆钮。定位约定同 `Fab.tsx`（安卓）。 */
import * as React from 'react';
import { View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import type { FabProps } from './Fab';
import { Glass } from './Glass.ios';
import { Icon } from './Icon';
import { Pressable } from './Pressable';

export type { FabProps };

export function Fab({ Icon: source, accessibilityLabel, onPress, disabled = false, testID, bottom }: FabProps): React.ReactElement {
  const theme = useTheme();
  const size = theme.space('space_12') + theme.space('space_2');
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: theme.space('space_4'), bottom: bottom ?? theme.space('space_4') }}>
      <Pressable testID={testID} feedback="none" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress}>
        <Glass tint="action-accent" fallback="action-accent" flat={disabled} interactive={!disabled}
          style={{ width: size, height: size, borderRadius: theme.radius('radius_full'), alignItems: 'center', justifyContent: 'center' }}>
          <Icon source={source} size="large" tint="onAccent" />
        </Glass>
      </Pressable>
    </View>
  );
}
