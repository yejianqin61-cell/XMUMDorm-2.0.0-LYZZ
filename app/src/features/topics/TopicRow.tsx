import * as React from 'react';
import { useRouter } from 'expo-router';

import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { useI18n } from '@/i18n';
import type { Topic } from './model';

export function TopicRow({ topic, rank }: { topic: Topic; rank: number }): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  return <ListItem testID={`topic-${topic.id}`} title={topic.title} meta={t('topics.count', { n: topic.postCount })}
    leading={<Text role="headline" emphasis="strong" colorToken={rank <= 3 ? 'text-danger' : 'text-muted'}>{String(rank)}</Text>}
    onPress={() => router.push(`/topics/${topic.id}` as never)} />;
}
