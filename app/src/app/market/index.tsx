import * as React from 'react';
import { SharedBoundary } from '@/components/ui/SharedBoundary';
import { MarketListScreen } from '@/features/marketplace/MarketScreens';

export default function Route(): React.ReactElement {
  return <SharedBoundary><MarketListScreen /></SharedBoundary>;
}
