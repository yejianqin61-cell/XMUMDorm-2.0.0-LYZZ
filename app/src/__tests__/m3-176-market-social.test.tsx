import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderApp } from './helpers/renderApp';
import { MarketDetailScreen } from '@/features/marketplace/MarketScreens';
import { getQueryClient } from '@/shared/queryClient';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => false }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: 'signedIn', isSignedIn: true, handleAuthFailure: jest.fn() }) }));
jest.mock('../../../shared/api/marketplace', () => ({
  getMarketplaceItemDetail: jest.fn(async () => ({
    id: 1, title: 'Book', description: 'Used', price: 12, status: 'on_sale', images: [], wants_count: 2, likes_count: 4,
    sellerInfo: { id: 9, name: 'Pioneer', on_sale_count: 3, sold_count: 12, joined_at: '2025-09-01T00:00:00Z' },
    viewer: { want: false, liked: false }, actions: { want: true },
  })),
  getMarketplaceComments: jest.fn(async () => ({ list: [{ id: 5, content: '450 可以吗', author: { name: 'ALin' } }] })),
  postMarketplaceComment: jest.fn(async () => ({ id: 6 })),
  toggleMarketplaceLike: jest.fn(async () => ({ liked: true, likes_count: 5 })),
  getMarketplaceMyThreadByItem: jest.fn(async () => null),
  buyerSendMarketplaceMessage: jest.fn(async () => ({ thread_id: 33 })),
  deleteMarketplaceComment: jest.fn(),
}));
const api = require('../../../shared/api/marketplace') as Record<string, jest.Mock>;
beforeEach(() => { getQueryClient().clear(); jest.clearAllMocks(); });

it('卖家摘要、点赞、留言', async () => {
  const view = await renderApp(<MarketDetailScreen itemId="1" />);
  await waitFor(() => expect(view.getByText('在售 3 件 · 已卖出 12 件 · 2025年9月 加入')).toBeTruthy());
  await fireEvent.press(view.getByTestId('market-like'));
  await waitFor(() => expect(view.getByTestId('market-like-count').props.children).toBe('5'));
  await waitFor(() => expect(view.getByText('450 可以吗')).toBeTruthy());
  await fireEvent.changeText(view.getByTestId('market-comment-input'), ' 今晚能拿 ');
  await fireEvent.press(view.getByTestId('market-comment-send'));
  await waitFor(() => expect(api.postMarketplaceComment).toHaveBeenCalledWith(1, '今晚能拿'));
});

it('没聊过：私信卖家先写第一句，发出后进会话', async () => {
  const view = await renderApp(<MarketDetailScreen itemId="1" />);
  await waitFor(() => expect(view.getByTestId('market-contact')).toBeTruthy());
  await fireEvent.press(view.getByTestId('market-contact'));
  await waitFor(() => expect(view.getByTestId('market-contact-input')).toBeTruthy());
  await fireEvent.changeText(view.getByTestId('market-contact-input'), '还在吗');
  await fireEvent.press(view.getByTestId('market-contact-send'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/me/chat/[threadId]', params: { threadId: '33' } }));
  expect(api.buyerSendMarketplaceMessage).toHaveBeenCalledWith(1, '还在吗');
});
