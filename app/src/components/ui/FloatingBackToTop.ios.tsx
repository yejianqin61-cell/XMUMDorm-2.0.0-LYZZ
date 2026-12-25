/** FloatingBackToTop iOS 版：液态玻璃圆钮。显隐与位置约定同 `FloatingBackToTop.tsx`（安卓）。 */
import * as React from 'react';
import { View } from 'react-native';
import ArrowUp from 'lucide-react-native/icons/arrow-up';

import { useTheme } from '@/design-system/theme';
import { useTabBar } from '@/features/navigation/tabBarState';
import type { FloatingBackToTopProps } from './FloatingBackToTop';
import { Glass } from './Glass.ios';
import { Icon } from './Icon';
import { Pressable } from './Pressable';

export type { FloatingBackToTopProps };

export function FloatingBackToTop({ visible, onPress, label, testID, aboveFab = false }: FloatingBackToTopProps): React.ReactElement | null {
  const theme = useTheme();
  const { clearance } = useTabBar();
  if (!visible) return null;
  const gap = theme.space(aboveFab ? 'space_12' : 'space_6') + (aboveFab ? theme.space('space_12') : 0);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: theme.space('space_4'), bottom: gap + clearance }}>
      <Pressable testID={testID} feedback="none" onPress={onPress} accessibilityLabel={label}>
        <Glass interactive fallback="bg-surface"
          style={{ width: theme.touchTarget, height: theme.touchTarget, borderRadius: theme.radius('radius_full'), alignItems: 'center', justifyContent: 'center' }}>
          <Icon source={ArrowUp} size="body" tint="primary" />
        </Glass>
      </Pressable>
    </View>
  );
}
