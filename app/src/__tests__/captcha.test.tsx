/** 发码前的人机验证：没通过不能点发码；通过后 token 随请求发出，用一次就作废。 */
import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import LoginScreen from '@/app/login';
import { RegisterScreen } from '@/features/auth/RegisterScreen';
import { ResetPasswordScreen } from '@/features/auth/ResetPasswordScreen';
import { getQueryClient } from '@/shared/queryClient';
import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => {
  const router = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, usePathname: () => '/login', useNavigation: () => ({ dispatch: jest.fn(), addListener: () => () => undefined }) };
});
jest.mock('react-native-webview', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: View };
});
jest.mock('../../../shared/api/auth', () => ({
  sendVerificationCode: jest.fn(), verifyRegisterCode: jest.fn(), sendResetCode: jest.fn(), resetPassword: jest.fn(),
  isMailVerifyEnabled: jest.fn().mockResolvedValue(false), getCaptchaSiteKey: jest.fn(),
}));
const mockLogin = jest.fn();
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: 'signedOut', login: (...args: unknown[]) => mockLogin(...args) }) }));
const api = require('../../../shared/api/auth') as Record<string, jest.Mock>;
const message = (body: unknown) => ({ nativeEvent: { data: JSON.stringify(body) } });

beforeEach(async () => {
  getQueryClient().clear();
  jest.clearAllMocks();
  await require('@/shared/storage').removeItem('draft:auth:register-email');
  api.isMailVerifyEnabled.mockResolvedValue(false);
  api.getCaptchaSiteKey.mockResolvedValue('site');
  api.sendVerificationCode.mockResolvedValue({ success: true });
  api.sendResetCode.mockResolvedValue({ success: true });
});
afterEach(() => getQueryClient().clear());

it.each([
  ['register', 'sendVerificationCode', RegisterScreen],
  ['reset', 'sendResetCode', ResetPasswordScreen],
] as const)('%s：通过后才能发码，发完换新的验证', async (id, call, Page) => {
  const view = await renderApp(<Page />);
  await fireEvent.changeText(view.getByTestId(`${id}-email`), 'CST2509054');
  await waitFor(() => expect(view.getByTestId('captcha')).toBeTruthy());
  await fireEvent.press(view.getByTestId(`${id}-send-code`));
  expect(api[call]).not.toHaveBeenCalled();

  await fireEvent(view.getByTestId('captcha'), 'message', message({ type: 'captcha-token', token: 'tok-1' }));
  await fireEvent.press(view.getByTestId(`${id}-send-code`));
  await waitFor(() => expect(api[call]).toHaveBeenCalledWith('cst2509054@xmu.edu.my', 'tok-1'));
  await waitFor(() => expect(view.getByTestId(`${id}-send-code`).props.accessibilityState.disabled).toBe(true));
});

it('没启用 → 不显示，直接能发', async () => {
  api.getCaptchaSiteKey.mockResolvedValue(null);
  const view = await renderApp(<RegisterScreen />);
  await fireEvent.changeText(view.getByTestId('register-email'), 'CST2509054');
  await fireEvent.press(view.getByTestId('register-send-code'));
  await waitFor(() => expect(api.sendVerificationCode).toHaveBeenCalled());
  expect(view.queryByTestId('captcha')).toBeNull();
});

it('加载失败 → 说明并能重试；看不懂的消息不理会', async () => {
  const view = await renderApp(<RegisterScreen />);
  await waitFor(() => expect(view.getByTestId('captcha')).toBeTruthy());
  await fireEvent(view.getByTestId('captcha'), 'message', { nativeEvent: { data: 'hello' } });
  await fireEvent(view.getByTestId('captcha'), 'message', message(null));
  expect(view.queryByTestId('captcha-failed')).toBeNull();
  await fireEvent(view.getByTestId('captcha'), 'message', message({ type: 'captcha-error' }));
  await fireEvent.press(view.getByTestId('captcha-retry'));
  expect(view.getByTestId('captcha')).toBeTruthy();
});

it('登录：平时没有验证框；后端要求后出现，通过才能再点登录', async () => {
  mockLogin.mockResolvedValueOnce({ ok: false, code: 'CAPTCHA', failure: 'badCredentials', error: { kind: 'service' } });
  mockLogin.mockResolvedValueOnce({ ok: true });
  const view = await renderApp(<LoginScreen />);
  await fireEvent.changeText(view.getByTestId('login-identifier'), 'amy');
  await fireEvent.changeText(view.getByTestId('login-password'), 'pw');
  expect(view.queryByTestId('captcha')).toBeNull();
  await fireEvent.press(view.getByTestId('login-submit'));
  await waitFor(() => expect(view.getByTestId('captcha')).toBeTruthy());
  await fireEvent.press(view.getByTestId('login-submit'));
  expect(mockLogin).toHaveBeenCalledTimes(1);

  await fireEvent(view.getByTestId('captcha'), 'message', message({ type: 'captcha-token', token: 'tok-9' }));
  await fireEvent.press(view.getByTestId('login-submit'));
  await waitFor(() => expect(mockLogin).toHaveBeenLastCalledWith('amy', 'pw', 'tok-9'));
});
