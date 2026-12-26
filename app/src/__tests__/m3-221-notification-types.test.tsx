/**
 * issue 221：服务端发出的每一类通知目标都有明确落点；“全部已读”读掉的是这一类的全部未读。
 * 目标类型清单来自服务端写入处（routes/*.js 的 `extra.targetType` 与 `getPostTarget`）。
 */
import * as React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';

import { MailboxScreen } from '@/features/mailbox/MailboxScreen';
import { resolveTarget } from '@/features/mailbox/targets';
import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/features/push/PushSetting', () => ({ PushPrompt: () => null }));
jest.mock('@/features/mailbox/useUnread', () => ({ useUnread: () => ({ refresh: jest.fn() }) }));
const mockList = jest.fn();
const mockRead = jest.fn();
jest.mock('../../../shared/api/notifications', () => ({
  getNotifications: (options: unknown) => mockList(options),
  getUnreadSummary: async () => ({}),
  markNotificationsReadBatch: (ids: number[]) => mockRead(ids),
  clearNotificationsByCategory: jest.fn(),
}));

const target = (type: string) => ({ type, id: 7, title: null, path: '/web', available: true });

describe('逐类型落点', () => {
  it.each([
    ['post', '/campus/7'],
    ['club', '/clubs/7'],
    ['club_activity', '/clubs/activity/7'],
    ['club_post', '/clubs/post/7'],
    ['marketplace_item', '/market/7'],
    ['marketplace_thread', '/me/chat/7'],
    ['handbook_article', '/guides/7'],
    ['product', '/canteen/product/7'],
    ['announcement', '/campus/7'],
    ['campus_news', '/news/7'],
  ])('%s → %s', (type, href) => {
    expect(resolveTarget(target(type))).toEqual({ kind: 'route', href });
  });

  it.each(['campus_post', 'course_review'])(
    '%s 还没有 App 页面：只说明，不猜路径', (type) => {
      expect(resolveTarget(target(type)).kind).toBe('pending');
    });
});

it('全部已读读掉这一类的全部未读，不只当前列表', async () => {
  const unread = new Set(Array.from({ length: 120 }, (_, index) => index + 1));
  const row = (id: number) => ({ id, type: 'like', is_read: !unread.has(id), category: 'interaction', target: target('post') });
  mockList.mockImplementation(async (options: { is_read?: number }) => ({
    list: (options.is_read === 0 ? [...unread] : [1, 2]).slice(0, 50).map(row),
    unreadSummary: { total: unread.size, byCategory: { interaction: unread.size } },
  }));
  mockRead.mockImplementation(async (ids: number[]) => { ids.forEach((id) => unread.delete(id)); });

  const view = await renderApp(<MailboxScreen />);
  await waitFor(() => expect(view.getByTestId('notification-1')).toBeTruthy());
  await act(async () => { fireEvent.press(view.getByTestId('mailbox-more')); });
  await act(async () => { fireEvent.press(view.getByTestId('mailbox-menu-read')); });
  await waitFor(() => expect(unread.size).toBe(0));
});
