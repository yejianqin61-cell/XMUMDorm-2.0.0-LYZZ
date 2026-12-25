/** 广场「今日」里的热搜卡：前三条。没有话题或取不到就整块不画。 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { getTrendingTopics } from '../../../../shared/api/square';
import { readTopics, type Topic } from './model';
import { TopicRow } from './TopicRow';

export function HotTopicsCard(): React.ReactElement | null {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [topics, setTopics] = React.useState<readonly Topic[]>([]);
  React.useEffect(() => {
    let active = true;
    void getTrendingTopics().then((data: unknown) => { if (active) setTopics((readTopics(data) ?? []).slice(0, 3)); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (topics.length === 0) return null;
  return (
    <Surface testID="today-topics" rounded="radius_large" style={{ paddingVertical: theme.space('space_2') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_4') }}>
        <Text role="headline" emphasis="strong">{t('topics.title')}</Text>
        <Button testID="today-topics-all" label={t('news.more')} variant="link" size="small" onPress={() => router.push('/topics' as never)} />
      </View>
      {topics.map((topic, index) => <TopicRow key={topic.id} topic={topic} rank={index + 1} />)}
    </Surface>
  );
}
