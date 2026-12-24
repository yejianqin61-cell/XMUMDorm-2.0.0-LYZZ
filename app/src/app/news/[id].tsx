import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { NewsDetailScreen } from '@/features/campus-news/NewsScreens';

export default function NewsRoute(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  return <NewsDetailScreen newsId={typeof id === 'string' ? id : ''} />;
}
