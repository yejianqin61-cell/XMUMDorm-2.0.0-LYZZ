/**
 * 阶段C-02 · 提醒通知点击的公共导航宿主
 *
 * 宿主只做两件事：接前台事件 + 冷启动取最后响应，然后交给唯一映射（mock 掉）。
 * 全局只挂一次由源码断言（根布局里恰好一处）。
 */
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/features/auth/session', () => ({
  useSession: () => ({ status: mockStatus, identifier: 'someone@example.com' }),
}));
jest.mock('@/features/tools/cacheIdentity', () => ({ timetableIdentity: () => ({ scope: mockScope, epoch: 1 }) }));

jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(),
}));

jest.mock('@/features/mailbox/targets', () => ({
  resolveReminderTarget: jest.fn(),
}));

import * as React from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { renderApp } from './helpers/renderApp';
import { ToastHost } from '@/components/ui/Toast';
import { ReminderNotificationHost } from '@/features/notifications/ReminderNotificationHost';
import { resolveReminderTarget } from '@/features/mailbox/targets';

const mockPush = jest.fn();
let mockStatus = 'signedIn';
let mockScope = 'user:7:semester:2026-09';
let listener: ((response: unknown) => void) | null = null;
const remove = jest.fn();

const responseFor = (data: unknown) => ({ notification: { request: { content: { data } } } });
const mockedLast = Notifications.getLastNotificationResponseAsync as jest.Mock;
const mockedListen = Notifications.addNotificationResponseReceivedListener as jest.Mock;
const mockedResolve = resolveReminderTarget as jest.MockedFunction<typeof resolveReminderTarget>;

beforeEach(() => {
  mockPush.mockClear();
  mockStatus = 'signedIn';
  mockScope = 'user:7:semester:2026-09';
  listener = null;
  remove.mockClear();
  mockedLast.mockReset().mockResolvedValue(null);
  mockedListen.mockReset().mockImplementation((handler: (response: unknown) => void) => {
    listener = handler;
    return { remove };
  });
  mockedResolve.mockReset().mockReturnValue({ kind: 'route', href: '/tools/timetable?week=5&course=CS101' });
});

describe('提醒通知导航宿主（阶段C-02）', () => {
  it('前台收到点击：交给映射并跳转一次', async () => {
    await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(listener).not.toBeNull());
    await act(async () => listener?.(responseFor({ domain: 'class' })));
    expect(mockedResolve).toHaveBeenCalledWith({ domain: 'class' }, 'user:7');
    expect(mockPush).toHaveBeenCalledWith('/tools/timetable?week=5&course=CS101');
  });

  it('冷启动取到上次响应：同样跳转一次', async () => {
    mockedLast.mockResolvedValue(responseFor({ domain: 'class' }));
    await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  });

  it('登录态恢复之前的冷启动点击不丢：恢复后照样跳转', async () => {
    mockStatus = 'restoring';
    mockedLast.mockResolvedValue(responseFor({ domain: 'class' }));
    let refresh!: () => void;
    const Harness = () => { const [, tick] = React.useState(0); refresh = () => tick((n) => n + 1); return <ReminderNotificationHost key="host" />; };
    await renderApp(<Harness />);
    expect(mockedResolve).not.toHaveBeenCalled();
    mockStatus = 'signedIn';
    await act(async () => refresh());
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  });

  it('映射判为忽略/不可用时：不跳转', async () => {
    mockedResolve.mockReturnValue({ kind: 'ignore' });
    await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(listener).not.toBeNull());
    await act(async () => listener?.(responseFor({ domain: 'class' })));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('目标不可用：给一句可读提示，也不跳转', async () => {
    mockedResolve.mockReturnValue({ kind: 'unavailable', reason: 'gone' });
    const view = await renderApp(
      <>
        <ReminderNotificationHost />
        <ToastHost />
      </>
    );
    await waitFor(() => expect(listener).not.toBeNull());
    await act(async () => listener?.(responseFor({ domain: 'class' })));

    await waitFor(() => expect(view.getByText('提醒已失效')).toBeTruthy());
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('不是我的载荷：安静，既不提示也不跳', async () => {
    mockedResolve.mockReturnValue({ kind: 'ignore' });
    const view = await renderApp(
      <>
        <ReminderNotificationHost />
        <ToastHost />
      </>
    );
    await waitFor(() => expect(listener).not.toBeNull());
    await act(async () => listener?.(responseFor({ domain: 'class' })));

    expect(view.queryByText('提醒已失效')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('同一响应重复投递：只跳一次', async () => {
    mockedResolve.mockReturnValue({ kind: 'route', href: '/tools/timetable?week=5&course=CS101' });
    await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(listener).not.toBeNull());

    const response = responseFor({ domain: 'class', courseCode: 'CS101' });
    await act(async () => {
      listener?.(response);
      listener?.(response);
    });

    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('两条不同载荷：各跳一次', async () => {
    mockedResolve
      .mockReturnValueOnce({ kind: 'route', href: '/tools/timetable?week=5&course=CS101' })
      .mockReturnValueOnce({ kind: 'route', href: '/tools/timetable?week=6&course=MA201' });
    await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(listener).not.toBeNull());

    await act(async () => {
      listener?.(responseFor({ domain: 'class', courseCode: 'CS101' }));
      listener?.(responseFor({ domain: 'class', courseCode: 'MA201' }));
    });

    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  it('冷启动读到上次响应，监听又投递同一条：只跳一次', async () => {
    const response = responseFor({ domain: 'class', courseCode: 'CS101' });
    mockedLast.mockResolvedValue(response);
    mockedResolve.mockReturnValue({ kind: 'route', href: '/tools/timetable?week=5&course=CS101' });
    await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(listener).not.toBeNull());

    await act(async () => listener?.(response));

    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('卸载后移除监听', async () => {
    const view = await renderApp(<ReminderNotificationHost />);
    await waitFor(() => expect(listener).not.toBeNull());
    await act(async () => {
      view.unmount();
    });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('根布局只挂一个宿主（源码断言）', () => {
    const layout = fs.readFileSync(
      path.resolve(__dirname, '../app/_layout.tsx'),
      'utf8'
    );
    expect(layout.match(/<ReminderNotificationHost\b/g) ?? []).toHaveLength(1);
  });
});
