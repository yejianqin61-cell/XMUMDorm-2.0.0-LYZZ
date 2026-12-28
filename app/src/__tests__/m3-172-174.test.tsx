import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderApp } from './helpers/renderApp';
import { getQueryClient } from '@/shared/queryClient';
import { clearNamespace } from '@/shared/storage';
import { CanteenHome } from '@/features/square/CanteenHome';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@/features/mailbox/useUnread', () => ({ useMailboxBadge: () => ({}) }));
jest.mock('../../../shared/api/canteen', () => ({
  getRegions: jest.fn(async () => [{ id: 1, code: 'ly', name: 'LY 食堂' }, { id: 2, code: 'offcampus', name: '校外' }]),
  pickRandomMeal: jest.fn(),
  getFoodArticles: jest.fn(async () => ({ list: [], hasMore: false })),
}));
jest.mock('../../../shared/api/rankings', () => ({
  getRankingsHotProducts: jest.fn(async () => []),
  getRankingsTopShops: jest.fn(async () => [{ shop_id: 3, shop_name: '沙县小吃', rank: 1 }]),
  getRankingsBusyShops: jest.fn(async () => []),
  getRankingsNewHitProducts: jest.fn(async () => []),
  getRankingsActiveUsers: jest.fn(async () => []),
}));

beforeEach(async () => { await clearNamespace(); });

it('区域是字母牌，排行榜从下拉里切类别', async () => {
  const view = await renderApp(<QueryClientProvider client={getQueryClient()}><CanteenHome /></QueryClientProvider>);
  await waitFor(() => expect(view.getByTestId('canteen-regions')).toBeTruthy());
  expect(view.getByText('LY')).toBeTruthy();
  await fireEvent.press(view.getByTestId('canteen-ranking-select'));
  await fireEvent.press(view.getByText('好评店铺'));
  await waitFor(() => expect(view.getByTestId('canteen-ranking-shop-3')).toBeTruthy());
});
