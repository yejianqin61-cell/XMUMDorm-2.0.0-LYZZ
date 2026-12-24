/**
 * issue 162：首次启动引导。
 * 验收：3 屏、可跳过、只在首次启动出现、通知权限只在第三屏由用户点击触发。
 */
import * as React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent } from '@testing-library/react-native';

import { claimFirstLaunch } from '@/features/onboarding/firstLaunch';
import { OnboardingScreen } from '@/features/onboarding/OnboardingScreen';
import { clearNamespace } from '@/shared/storage';
import { renderApp } from './helpers/renderApp';

const mockRouter = { push: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
const mockRequest = jest.fn(async () => 'granted');
jest.mock('@/features/notifications/permissions', () => ({ notificationPermission: { request: () => mockRequest() } }));

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

describe('首次启动标记', () => {
  it('只有第一次返回 true，登出清缓存后也不再出现', async () => {
    expect(await claimFirstLaunch()).toBe(true);
    await clearNamespace();
    expect(await claimFirstLaunch()).toBe(false);
  });
});

describe('引导三屏', () => {
  const press = async (view: Awaited<ReturnType<typeof renderApp>>, id: string) => {
    await act(async () => { fireEvent.press(view.getByTestId(id)); });
  };

  it('任一屏点跳过即结束，且不请求权限', async () => {
    const view = await renderApp(<OnboardingScreen />);
    await press(view, 'onboarding-skip');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/tools');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('前两屏不请求权限；第三屏点开启才请求，然后结束', async () => {
    const view = await renderApp(<OnboardingScreen />);
    await press(view, 'onboarding-primary');
    await press(view, 'onboarding-secondary');
    expect(view.getByTestId('screen-onboarding-3')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
    await press(view, 'onboarding-primary');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/tools');
  });

  it('去连接打开 AC 系统，返回后停在第三屏', async () => {
    const view = await renderApp(<OnboardingScreen />);
    await press(view, 'onboarding-primary');
    await press(view, 'onboarding-primary');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/system/[id]', params: { id: 'ac' } });
    expect(view.getByTestId('screen-onboarding-3')).toBeTruthy();
  });
});
