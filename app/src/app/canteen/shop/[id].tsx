/** `S-09` 店铺菜品 —— 路由外壳 */
import * as React from 'react';
import { SharedBoundary } from '@/components/ui/SharedBoundary';
import { ShopMenu } from '@/features/square/ShopMenu';

export default function Route(): React.ReactElement {
  return <SharedBoundary><ShopMenu /></SharedBoundary>;
}
