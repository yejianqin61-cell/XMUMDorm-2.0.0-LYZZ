import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { UserProfileScreen } from '@/features/users/ProfileScreens';

export default function Route(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <UserProfileScreen userId={String(id ?? '')} />;
}
