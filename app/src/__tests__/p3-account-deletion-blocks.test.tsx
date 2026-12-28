/**
 * issue 208（注销账号）与 issue 211（屏蔽）——
 * 验收：阻塞时按钮禁用并说明原因；密码错误可重输且不登出；成功后登出并留在结果页；
 * 屏蔽列表可解除，失败保留该行；注销页对游客可达（结果页要在登出后留住）。
 */
import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { zh } from '@/i18n';
import { AccountDeletionScreen } from '@/features/me/AccountDeletionScreen';
import { BlockedUsersScreen } from '@/features/blocks/BlockedUsersScreen';
import { routeRequiresAuth } from '@/features/auth/gate';
import { getBlockedUsers, getDeletionStatus, requestAccountDeletion, unblockUser } from '../../../shared/api/users';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
const mockLogout = jest.fn();
const mockAuthFailure = jest.fn(async () => ({ kind: 'unknown' as const }));
let mockSignedIn = true;
jest.mock('@/features/auth/session', () => ({
  useSession: () => ({ isSignedIn: mockSignedIn, logout: mockLogout, handleAuthFailure: mockAuthFailure }),
}));
jest.mock('../../../shared/api/users', () => ({
  getDeletionStatus: jest.fn(),
  requestAccountDeletion: jest.fn(),
  getBlockedUsers: jest.fn(),
  unblockUser: jest.fn(),
}));

const mock = <T,>(fn: T) => fn as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  mock(getDeletionStatus).mockResolvedValue({ eligible: true, blockers: [] });
});

async function toPasswordStep() {
  const view = await renderApp(<AccountDeletionScreen />);
  await fireEvent.press(await view.findByTestId('deletion-continue'));
  await fireEvent.changeText(await view.findByTestId('deletion-password'), 'secret');
  return view;
}

describe('issue 208 注销账号', () => {
  it('有进行中订单时说明原因且不能继续', async () => {
    mock(getDeletionStatus).mockResolvedValue({ eligible: false, blockers: [{ code: 'ACTIVE_ORDERS', message: '有进行中的订单' }] });
    const view = await renderApp(<AccountDeletionScreen />);
    expect(await view.findByText('有进行中的订单')).toBeTruthy();
    await fireEvent.press(view.getByTestId('deletion-continue'));
    expect(view.queryByTestId('deletion-submit')).toBeNull();
  });

  it('检查失败时没有提交入口，可重试', async () => {
    mock(getDeletionStatus).mockRejectedValueOnce(new Error('down'));
    const view = await renderApp(<AccountDeletionScreen />);
    expect(await view.findByTestId('deletion-check-failed')).toBeTruthy();
    expect(view.queryByTestId('deletion-continue')).toBeNull();
  });

  it('密码错误：提示重输，⛔ 不走会话失效', async () => {
    mock(requestAccountDeletion).mockRejectedValue(Object.assign(new Error('x'), { status: 401, body: { code: 'WRONG_PASSWORD' } }));
    const view = await toPasswordStep();
    await fireEvent.press(view.getByTestId('deletion-submit'));
    expect(await view.findByText(zh['me.deletion.wrongPassword'])).toBeTruthy();
    expect(mockAuthFailure).not.toHaveBeenCalled();
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it('成功：显示预定日期并登出', async () => {
    mock(requestAccountDeletion).mockResolvedValue({ scheduled_at: '2026-12-29T12:00:00.000Z' });
    const view = await toPasswordStep();
    await fireEvent.press(view.getByTestId('deletion-submit'));
    expect(await view.findByTestId('deletion-done')).toBeTruthy();
    expect(requestAccountDeletion).toHaveBeenCalledWith({ password: 'secret', deleteContent: false });
    await waitFor(() => expect(mockLogout).toHaveBeenCalled());
  });

  it('游客看到登录入口；该路由不被会话门拦走', async () => {
    mockSignedIn = false;
    const view = await renderApp(<AccountDeletionScreen />);
    expect(view.getByTestId('deletion-login')).toBeTruthy();
    expect(getDeletionStatus).not.toHaveBeenCalled();
    expect(routeRequiresAuth('/me/delete-account')).toBe(false);
    expect(routeRequiresAuth('/me/blocks')).toBe(true);
  });
});

describe('issue 211 已屏蔽用户', () => {
  const list = { list: [{ id: 2, nickname: '某人', username: 'u2', blocked_at: '2026-12-21T00:00:00.000Z' }], hasMore: false, nextCursor: null };

  it('解除成功后移除该行', async () => {
    mock(getBlockedUsers).mockResolvedValue(list);
    mock(unblockUser).mockResolvedValue({});
    const view = await renderApp(<BlockedUsersScreen />);
    await fireEvent.press(await view.findByTestId('unblock-2'));
    await waitFor(() => expect(view.queryByTestId('block-row-2')).toBeNull());
    expect(unblockUser).toHaveBeenCalledWith(2);
  });

  it('解除失败保留该行', async () => {
    mock(getBlockedUsers).mockResolvedValue(list);
    mock(unblockUser).mockRejectedValue(new Error('down'));
    const view = await renderApp(<BlockedUsersScreen />);
    await fireEvent.press(await view.findByTestId('unblock-2'));
    await waitFor(() => expect(mockAuthFailure).toHaveBeenCalled());
    expect(view.getByTestId('block-row-2')).toBeTruthy();
  });
});
