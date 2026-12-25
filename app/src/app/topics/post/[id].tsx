import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { TopicPostScreen } from '@/features/topics/TopicPostScreen';

export default function Route(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TopicPostScreen postId={Number(id) || 0} />;
}
