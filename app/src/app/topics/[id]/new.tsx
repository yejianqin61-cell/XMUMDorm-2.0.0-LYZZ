import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { TopicPublishScreen } from '@/features/topics/TopicPublishScreen';

export default function Route(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TopicPublishScreen topicId={Number(id) || 0} />;
}
