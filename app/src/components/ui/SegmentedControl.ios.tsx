/** SegmentedControl（C14）iOS 版：选中项是一枚液态玻璃。项数规则与读屏约定同 `SegmentedControl.tsx`（安卓）。 */
import * as React from 'react';
import { View } from 'react-native';

import { useTheme } from '@/design-system/theme';
import { Glass } from './Glass.ios';
import { Pressable } from './Pressable';
import type { SegmentedControlProps, SegmentedOption } from './SegmentedControl';
import { Text } from './Text';

export type { SegmentedControlProps, SegmentedOption };

export const SEGMENTED_MIN_ITEMS = 2;
export const SEGMENTED_MAX_ITEMS = 5;

export function isSegmentedCountValid(count: number): boolean {
  return count >= SEGMENTED_MIN_ITEMS && count <= SEGMENTED_MAX_ITEMS;
}

export function SegmentedControl({ options, value, onChange, withCount = false, disabled = false, style, testID }: SegmentedControlProps): React.ReactElement {
  const theme = useTheme();
  const round = theme.radius('radius_full');
  return (
    <View testID={testID} style={[{ flexDirection: 'row', padding: theme.space('space_1'), borderRadius: round, backgroundColor: theme.color['bg-sunken'].value }, style]}>
      {options.map((option) => {
        const selected = option.value === value;
        const label = withCount && typeof option.count === 'number' ? `${option.label} ${option.count}` : option.label;
        const cell = { flexGrow: 1, minHeight: theme.touchTarget, borderRadius: round, alignItems: 'center', justifyContent: 'center' } as const;
        const text = <Text role="label" emphasis={selected ? 'strong' : 'regular'} colorToken={selected ? 'text-primary' : 'text-secondary'} numberOfLines={1}>{label}</Text>;
        return (
          <Pressable key={option.value} testID={testID ? `${testID}-${option.value}` : undefined} feedback="none" contentAlign="stretch"
            onPress={() => onChange?.(option.value)} disabled={disabled} accessibilityRole="radio" accessibilityLabel={label}
            accessibilityState={{ checked: selected }} style={{ flex: 1 }}>
            {selected
              ? <Glass interactive={!disabled} flat={disabled} fallback="bg-surface" style={cell}>{text}</Glass>
              : <View style={cell}>{text}</View>}
          </Pressable>
        );
      })}
    </View>
  );
}
