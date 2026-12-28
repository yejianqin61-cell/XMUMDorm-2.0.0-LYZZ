import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { TopicScreen } from '@/features/topics/TopicScreens';

export default function Route(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TopicScreen topicId={Number(id) || 0} />;
}
