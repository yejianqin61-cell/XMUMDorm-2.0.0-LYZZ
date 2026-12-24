import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ShopStoreScreen } from '@/features/shop/ShopScreens';

export default function Route(): React.ReactElement {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopStoreScreen slug={String(slug ?? '')} />;
}
