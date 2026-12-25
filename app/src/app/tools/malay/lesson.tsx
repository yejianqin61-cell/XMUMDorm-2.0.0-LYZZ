import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { LessonScreen } from '@/features/malay/LessonScreen';

export default function Route(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <LessonScreen key={String(id)} lessonId={String(id ?? '')} />;
}
