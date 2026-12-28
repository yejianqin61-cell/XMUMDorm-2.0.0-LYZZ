import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ShopOrderScreen } from '@/features/shop/OrderScreens';

export default function Route(): React.ReactElement {
  const { slug, orderId } = useLocalSearchParams<{ slug: string; orderId: string }>();
  return <ShopOrderScreen slug={String(slug ?? '')} orderId={String(orderId ?? '')} />;
}
