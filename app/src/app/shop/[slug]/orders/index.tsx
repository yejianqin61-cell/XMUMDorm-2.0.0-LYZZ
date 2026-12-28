import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ShopOrdersScreen } from '@/features/shop/OrderScreens';

export default function Route(): React.ReactElement {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopOrdersScreen slug={String(slug ?? '')} />;
}
