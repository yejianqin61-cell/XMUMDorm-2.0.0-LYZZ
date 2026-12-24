/** issue 183：离开签到页不卸载同一个 WebView（它的 sessionStorage 才留得住）。 */
import * as React from 'react';
import { act } from '@testing-library/react-native';

import { CheckinHost } from '@/features/tools/CheckinHost';
import { checkinKeepAlive } from '@/features/tools/checkinKeepAlive';
import { clearSchoolSession } from '@/features/tools/schoolSession';
import { renderApp } from './helpers/renderApp';

const mockMounts = jest.fn();
jest.mock('@/features/tools/SchoolSystemWebView', () => ({
  SchoolSystemWebView: () => {
    const R = require('react');
    R.useEffect(() => { mockMounts('mount'); return () => mockMounts('unmount'); }, []);
    return null;
  },
}));
let mockStatus = 'signedOut';
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: mockStatus }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));

beforeEach(() => { checkinKeepAlive.reset(); mockMounts.mockClear(); mockStatus = 'signedOut'; });

it('没打开过就不加载；收起再打开是同一个页面；清除会话才丢掉', async () => {
  const view = await renderApp(<CheckinHost />);
  expect(view.queryByTestId('checkin-host')).toBeNull();
  await act(async () => checkinKeepAlive.show());
  await act(async () => checkinKeepAlive.hide());
  await act(async () => checkinKeepAlive.show());
  expect(mockMounts.mock.calls).toEqual([['mount']]);
  await act(async () => { await clearSchoolSession('checkin'); });
  expect(mockMounts.mock.calls).toEqual([['mount'], ['unmount']]);
});

it('App 账号退出时丢掉签到页', async () => {
  mockStatus = 'signedIn';
  await renderApp(<CheckinHost />);
  await act(async () => checkinKeepAlive.show());
  mockStatus = 'signedOut';
  await act(async () => checkinKeepAlive.hide()); // 触发重渲染，读到新的会话状态
  expect(checkinKeepAlive.get().mounted).toBe(false);
});
