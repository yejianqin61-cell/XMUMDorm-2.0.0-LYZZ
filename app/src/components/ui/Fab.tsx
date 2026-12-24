/** Fab —— 右下角悬浮圆钮（美团黄底深墨图标）。定位相对父容器右下角。 */
import * as React from 'react';
import { View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { Icon, type IconComponent } from './Icon';
import { Pressable } from './Pressable';

export type FabProps = {
  Icon: IconComponent;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
};

export function Fab({ Icon: source, accessibilityLabel, onPress, disabled, testID }: FabProps): React.ReactElement {
  const theme = useTheme();
  const size = theme.space('space_12') + theme.space('space_2');
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: theme.space('space_4'), bottom: theme.space('space_4') }}>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled} onPress={onPress}
        style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['action-accent'].value }}>
        <Icon source={source} size="large" tint="onAccent" />
      </Pressable>
    </View>
  );
}
