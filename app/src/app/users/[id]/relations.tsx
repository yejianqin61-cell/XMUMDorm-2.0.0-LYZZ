import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { UserRelationsScreen } from '@/features/users/ProfileScreens';

export default function Route(): React.ReactElement {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  return <UserRelationsScreen userId={String(id ?? '')} tab={String(tab ?? '')} />;
}
