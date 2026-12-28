/** IconButton（C02）iOS 版：在顶栏里是液态玻璃圆钮，在内容里仍是无底图标。约定同 `IconButton.tsx`（安卓）。 */
import * as React from 'react';
import { View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { Glass, GlassBarContext } from './Glass.ios';
import type { IconButtonProps, IconComponent } from './IconButton';
import { Pressable } from './Pressable';
import { Text } from './Text';

export type { IconButtonProps, IconComponent };

export function IconButton({ Icon, accessibilityLabel, onPress, badgeCount, disabled = false, testID }: IconButtonProps): React.ReactElement {
  const theme = useTheme();
  const inBar = React.useContext(GlassBarContext);
  const showBadge = typeof badgeCount === 'number' && badgeCount > 0;
  const icon = <Icon size={theme.space('space_6')} color={theme.color[disabled ? 'icon-disabled' : 'icon-primary'].value} />;
  return (
    <Pressable
      testID={testID}
      feedback={inBar ? 'none' : 'opacity'}
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={showBadge ? `${accessibilityLabel} · ${badgeCount}` : accessibilityLabel}
    >
      {inBar ? (
        <Glass fallback="bg-sunken" flat={disabled} interactive={!disabled}
          style={{ width: theme.touchTarget, height: theme.touchTarget, borderRadius: theme.radius('radius_full'), alignItems: 'center', justifyContent: 'center' }}>
          {icon}
        </Glass>
      ) : icon}
      {showBadge ? (
        <View pointerEvents="none" style={{
          position: 'absolute', top: theme.space('space_1'), right: theme.space('space_1'), minWidth: theme.space('space_4'),
          paddingHorizontal: theme.space('space_1'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['state-danger'].value,
        }}>
          <Text role="caption" emphasis="strong" colorToken="text-on-state" align="center" numberOfLines={1}>
            {badgeCount > 99 ? '99+' : String(badgeCount)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
