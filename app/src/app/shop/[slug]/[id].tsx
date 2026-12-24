import * as React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ShopProductScreen } from '@/features/shop/ShopScreens';

export default function Route(): React.ReactElement {
  const { slug, id } = useLocalSearchParams<{ slug: string; id: string }>();
  return <ShopProductScreen slug={String(slug ?? '')} productId={String(id ?? '')} />;
}
