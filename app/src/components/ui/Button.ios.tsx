/** Button（C01）iOS 版：液态玻璃胶囊。行为、文案与读屏约定同 `Button.tsx`（安卓）。 */
import * as React from 'react';
import { ActivityIndicator } from 'react-native';

import { useTheme } from '@/design-system/theme';
import type { SpaceKey } from '@/design-system/px';
import type { DarkColorTokenName } from '@/design-system/tokens';
import type { ButtonProps, ButtonSize, ButtonVariant } from './Button';
import { Glass } from './Glass.ios';
import { Pressable } from './Pressable';
import { Text } from './Text';

export type { ButtonProps, ButtonSize, ButtonVariant };

type VariantSpec = { glass: boolean; tint?: DarkColorTokenName; fallback: DarkColorTokenName; label: DarkColorTokenName };

const VARIANT: Record<ButtonVariant, VariantSpec> = {
  primary: { glass: true, tint: 'action-accent', fallback: 'action-accent', label: 'text-on-accent' },
  secondary: { glass: true, fallback: 'bg-sunken', label: 'text-primary' },
  danger: { glass: true, tint: 'state-danger', fallback: 'state-danger', label: 'text-on-state' },
  ghost: { glass: false, fallback: 'bg-sunken', label: 'text-primary' },
  link: { glass: false, fallback: 'bg-sunken', label: 'text-brand' },
};

const SIZE: Record<ButtonSize, { paddingH: SpaceKey; paddingV: SpaceKey }> = {
  small: { paddingH: 'space_4', paddingV: 'space_2' },
  medium: { paddingH: 'space_6', paddingV: 'space_3' },
  large: { paddingH: 'space_6', paddingV: 'space_4' },
};

export function Button({
  label, variant = 'primary', size = 'medium', onPress, loading = false, disabled = false, fullWidth = false, style, testID,
}: ButtonProps): React.ReactElement {
  const theme = useTheme();
  const spec = VARIANT[variant];
  const spacing = SIZE[size];
  const box = {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    minHeight: theme.touchTarget, gap: theme.space('space_2'), borderRadius: theme.radius('radius_full'),
    // 无底按钮没有胶囊边，左右少留一点，好与旁边内容对齐
    paddingHorizontal: theme.space(spec.glass ? spacing.paddingH : 'space_3'), paddingVertical: theme.space(spacing.paddingV),
  } as const;
  const content = (
    <>
      {loading ? (
        <ActivityIndicator size="small" color={theme.color[spec.label].value}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      ) : null}
      <Text role="label" emphasis="strong" colorToken={spec.label} numberOfLines={1}>{label}</Text>
    </>
  );
  return (
    <Pressable
      testID={testID}
      // 玻璃自带按压反馈；无底按钮沿用透明度
      feedback={spec.glass ? 'none' : 'opacity'}
      contentAlign="stretch"
      onPress={() => { if (!disabled && !loading) onPress?.(); }}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={[fullWidth ? { alignSelf: 'stretch' } : null, spec.glass ? null : box, style]}
    >
      {spec.glass
        ? <Glass tint={spec.tint} fallback={spec.fallback} flat={disabled} interactive={!disabled && !loading} style={[box, { flexGrow: 1 }]}>{content}</Glass>
        : content}
    </Pressable>
  );
}
