import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import Newspaper from 'lucide-react-native/icons/newspaper';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { Icon } from '@/components/ui/Icon';
import { Pressable } from '@/components/ui/Pressable';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';

/** 广场「今日」里的快讯入口。 */
export function NewsEntry(): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  return <Pressable testID="square-news-entry" accessibilityLabel={t('news.title')} onPress={() => router.push('/news' as never)}
    contentAlign="stretch" style={{ paddingHorizontal: theme.space('space_3'), paddingVertical: theme.space('space_3'), borderRadius: theme.radius('radius_large'),
      backgroundColor: theme.color['bg-surface'].value }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
      <Icon source={Newspaper} size="body" tint="brand" />
      <View style={{ flex: 1 }}><Text role="body" emphasis="strong">{t('news.title')}</Text></View>
      <Icon source={ChevronRight} size="body" tint="secondary" />
    </View>
  </Pressable>;
}
