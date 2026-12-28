/** 发帖页的图片格子：三列缩略图、× 删除、＋ 继续加、长按拖动排序。 */
import * as React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Plus from 'lucide-react-native/icons/plus';
import X from 'lucide-react-native/icons/x';

import { Icon } from '@/components/ui/Icon';
import { Pressable } from '@/components/ui/Pressable';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { PublishImage } from './images';

const COLUMNS = 3;
const LONG_PRESS_MS = 250;

/** 拖了 (dx, dy) 之后落在第几格 */
export function dropIndex(index: number, dx: number, dy: number, step: number, count: number): number {
  if (step <= 0) return index;
  const column = Math.min(COLUMNS - 1, Math.max(0, (index % COLUMNS) + Math.round(dx / step)));
  const row = Math.max(0, Math.floor(index / COLUMNS) + Math.round(dy / step));
  return Math.min(count - 1, row * COLUMNS + column);
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function ComposeImages({ images, max, onChange, onAdd, disabled }: {
  images: readonly PublishImage[];
  max: number;
  onChange: (next: PublishImage[]) => void;
  onAdd: () => void;
  disabled: boolean;
}): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const gap = theme.space('space_2');
  const [width, setWidth] = React.useState(0);
  const size = width > 0 ? Math.floor((width - gap * (COLUMNS - 1)) / COLUMNS) : theme.space('space_12') * 2;
  return (
    <View style={{ gap: theme.space('space_2') }}>
      <View testID="compose-images" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
        {images.map((image, index) => (
          <Thumb key={image.uri} image={image} index={index} size={size} step={size + gap} count={images.length} disabled={disabled}
            onMove={(to) => onChange(moveItem(images, index, to))} onRemove={() => onChange(images.filter((_, at) => at !== index))} />
        ))}
        {images.length < max ? (
          <Pressable testID="compose-add-image" disabled={disabled} onPress={onAdd} accessibilityRole="button" accessibilityLabel={t('publish.gallery.add')}
            style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius('radius_medium'),
              borderStyle: 'dashed', borderWidth: theme.borderWidth('border_width_brutal'), borderColor: theme.color['border-strong'].value }}>
            <Icon source={Plus} size="large" tint="secondary" />
          </Pressable>
        ) : null}
      </View>
      {images.length > 1 ? <Text role="caption" colorToken="text-muted">{t('publish.gallery.reorder')}</Text> : null}
    </View>
  );
}

function Thumb({ image, index, size, step, count, disabled, onMove, onRemove }: {
  image: PublishImage; index: number; size: number; step: number; count: number; disabled: boolean;
  onMove: (to: number) => void; onRemove: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lifted = useSharedValue(0);
  const drag = usePanGesture({
    runOnJS: true,
    enabled: !disabled && count > 1,
    activateAfterLongPress: LONG_PRESS_MS,
    onActivate: () => { lifted.value = 1; },
    onUpdate: (event) => { x.value = event.translationX; y.value = event.translationY; },
    onDeactivate: (event) => {
      const to = event.canceled ? index : dropIndex(index, event.translationX, event.translationY, step, count);
      if (to !== index) onMove(to);
    },
    onFinalize: () => { x.value = 0; y.value = 0; lifted.value = 0; },
  });
  const style = useAnimatedStyle(() => ({
    zIndex: lifted.value,
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: lifted.value ? 1.06 : 1 }],
  }));
  return (
    <GestureDetector gesture={drag}>
      <Animated.View testID={`compose-image-${index}`} style={[{ width: size, height: size }, style]} accessible
        accessibilityLabel={t('screen.campus.mediaPosition', { index: index + 1, total: count })}
        accessibilityActions={count > 1 ? [{ name: 'increment', label: t('publish.gallery.later') }, { name: 'decrement', label: t('publish.media.earlier') }] : undefined}
        onAccessibilityAction={(event) => {
          const to = index + (event.nativeEvent.actionName === 'increment' ? 1 : -1);
          if (to >= 0 && to < count) onMove(to);
        }}>
        <Image source={{ uri: image.uri }} contentFit="cover" style={{ width: size, height: size, borderRadius: theme.radius('radius_medium') }} />
        {/* 点击区是整个右上角，看得见的只是小圆点，不挡图 */}
        <Pressable testID={`compose-remove-${index}`} disabled={disabled} onPress={onRemove} accessibilityRole="button" accessibilityLabel={t('publish.media.remove')}
          style={{ position: 'absolute', top: 0, end: 0, alignItems: 'flex-end', justifyContent: 'flex-start', padding: theme.space('space_1') }}>
          <View style={{ width: theme.space('space_6'), height: theme.space('space_6'), alignItems: 'center', justifyContent: 'center',
            borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['bg-surface'].value }}>
            <Icon source={X} size="inline" tint="primary" />
          </View>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}
