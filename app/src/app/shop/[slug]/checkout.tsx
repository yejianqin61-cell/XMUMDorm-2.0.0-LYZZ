import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ShopCheckoutScreen } from '@/features/shop/CheckoutScreen';

export default function Route(): React.ReactElement {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopCheckoutScreen slug={String(slug ?? '')} />;
}
