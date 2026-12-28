import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ShopCartScreen } from '@/features/shop/CartScreen';

export default function Route(): React.ReactElement {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopCartScreen slug={String(slug ?? '')} />;
}
