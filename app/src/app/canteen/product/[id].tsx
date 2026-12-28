/** `S-10` 菜品详情 —— 路由外壳 */
import * as React from 'react';
import { SharedBoundary } from '@/components/ui/SharedBoundary';
import { DishDetail } from '@/features/square/DishDetail';

export default function Route(): React.ReactElement {
  return <SharedBoundary><DishDetail /></SharedBoundary>;
}
