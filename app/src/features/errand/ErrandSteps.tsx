/** 跑腿状态步进：待接单 → 已接单 → 已完成（原型 ErrandDetail，issue 177）。 */
import * as React from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';

const STEPS = [
  { key: 'open', labelKey: 'screen.errand.open' },
  { key: 'taken', labelKey: 'screen.errand.taken' },
  { key: 'done', labelKey: 'screen.errand.done' },
] as const;

export function ErrandSteps({ status }: { status: string }): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const current = STEPS.findIndex((step) => step.key === status);
  return (
    <View testID="errand-steps" accessible accessibilityLabel={t(STEPS[Math.max(0, current)].labelKey)}
      style={{ flexDirection: 'row', gap: theme.space('space_2') }}>
      {STEPS.map((step, index) => (
        <View key={step.key} testID={`errand-step-${step.key}${index === current ? '-current' : ''}`} style={{ flex: 1, gap: theme.space('space_1') }}>
          {/* 走过的步用色条填满，当前步文字加粗（不只靠颜色） */}
          <View style={{ height: theme.space('space_1'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color[index <= current ? 'action-accent' : 'bg-sunken'].value }} />
          <Text role="caption" align="center" emphasis={index === current ? 'strong' : 'regular'} colorToken={index === current ? 'text-primary' : 'text-muted'}>
            {t(step.labelKey)}
          </Text>
        </View>
      ))}
    </View>
  );
}
