/** 发布第二步：大图预览 + 样式条 + 配色。 */
import * as React from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Pressable } from '@/components/ui/Pressable';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { WallPoster } from './WallPoster';
import { WallPosterPager } from './WallPosterPager';
import { wallPosterStyleAt } from './wallPosterLayout';
import { posterToken, WALL_COLOR_NAMES, WALL_TEMPLATE_IDS, WALL_TEMPLATE_NAMES, WALL_TEMPLATES, type WallPosterStyle } from './wallPosterTemplates';

const THUMB_WIDTH = 72;

export function WallStylePicker({ content, value, onChange, disabled }: {
  content: string;
  value: WallPosterStyle;
  onChange: (style: WallPosterStyle) => void;
  disabled: boolean;
}): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const colors = WALL_TEMPLATES[value.layoutId];
  const combinations = WALL_TEMPLATE_IDS.length * 3;
  const shuffle = () => {
    let next = value;
    while (next.layoutId === value.layoutId) next = wallPosterStyleAt(Math.floor(Math.random() * combinations));
    onChange(next);
  };
  return (
    <View style={{ gap: theme.space('space_4') }}>
      <View style={{ alignItems: 'center' }}>
        <WallPosterPager testID="wall-write-preview" content={content} posterStyle={value} width={Math.round(Math.min(width, 480) * 0.72)} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.space('space_3'), paddingHorizontal: theme.space('space_4') }}>
        {WALL_TEMPLATE_IDS.map((layoutId) => {
          const selected = layoutId === value.layoutId;
          return (
            <Pressable key={layoutId} testID={`wall-template-${layoutId}`} disabled={disabled} feedback="none" accessibilityRole="button"
              accessibilityLabel={t(WALL_TEMPLATE_NAMES[layoutId])} accessibilityState={{ selected }}
              onPress={() => onChange({ version: 2, layoutId, colorId: WALL_TEMPLATES[layoutId][0] })}
              style={{ alignItems: 'center', gap: theme.space('space_1') }}>
              <View style={{ padding: theme.space('space_1'), borderRadius: theme.radius('radius_medium'), borderWidth: theme.borderWidth('border_width_brutal'),
                borderColor: selected ? theme.color['text-brand'].value : 'transparent' }}>
                <View style={{ borderRadius: theme.radius('radius_small'), overflow: 'hidden' }}>
                  <WallPoster content={t('wall.poster.sample')} posterStyle={{ version: 2, layoutId, colorId: WALL_TEMPLATES[layoutId][0] }} width={THUMB_WIDTH} />
                </View>
              </View>
              <Text role="caption" colorToken={selected ? 'text-brand' : 'text-secondary'}>{t(WALL_TEMPLATE_NAMES[layoutId])}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space('space_2'), paddingHorizontal: theme.space('space_4') }}>
        {colors.length > 1 ? colors.map((colorId) => (
          <Chip key={colorId} testID={`wall-color-${colorId}`} variant="selectable" disabled={disabled} selected={colorId === value.colorId}
            label={t(WALL_COLOR_NAMES[colorId])} swatch={{ fill: posterToken(colorId, 'bg'), border: posterToken(colorId, 'line') }}
            onPress={() => onChange({ ...value, colorId })} />
        )) : null}
        <Button testID="wall-poster-shuffle" variant="secondary" size="small" disabled={disabled} label={t('wall.poster.shuffle')} onPress={shuffle} />
      </View>
    </View>
  );
}
