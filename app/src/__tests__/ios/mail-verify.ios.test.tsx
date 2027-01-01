/** 「收不到验证码」在 iOS 组件上也能走通（安卓那套见 ../mail-verify.test.tsx）。 */
import * as React from 'react';
import { Platform } from 'react-native';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { RegisterScreen } from '@/features/auth/RegisterScreen';
import { ResetPasswordScreen } from '@/features/auth/ResetPasswordScreen';
import { ToastProvider } from '@/components/ui/Toast';
import { getQueryClient } from '@/shared/queryClient';
import { renderApp } from '../helpers/renderApp';

jest.mock('expo-router', () => {
  const router = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useNavigation: () => ({ dispatch: jest.fn(), addListener: () => () => undefined }) };
});
jest.mock('../../../../shared/api/auth', () => ({
  sendVerificationCode: jest.fn(), verifyRegisterCode: jest.fn(), sendResetCode: jest.fn(), resetPassword: jest.fn(),
  isMailVerifyEnabled: jest.fn(), startMailVerify: jest.fn(), checkMailVerify: jest.fn(),
}));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: 'signedOut' }) }));
const api = require('../../../../shared/api/auth') as Record<string, jest.Mock>;

beforeEach(async () => {
  getQueryClient().clear();
  jest.clearAllMocks();
  await require('@/shared/storage').removeItem('draft:auth:register-email');
  api.isMailVerifyEnabled.mockResolvedValue(true);
  api.startMailVerify.mockResolvedValue({ success: true, address: 'verify@example.com', token: 'DORM-ABCD2345' });
  api.checkMailVerify.mockResolvedValue({ expired: false, verificationCode: '654321' });
});
afterEach(() => getQueryClient().clear());

it('确实用的是 iOS 组件', () => expect(Platform.OS).toBe('ios'));

it('注册：等待时给出收件人和主题；收到后自动填好验证码', async () => {
  api.checkMailVerify.mockResolvedValue({ expired: false, verificationCode: null });
  const view = await renderApp(<RegisterScreen />);
  await fireEvent.changeText(view.getByTestId('register-email'), 'CST2509054');
  await waitFor(() => expect(view.getByTestId('mail-verify-start')).toBeTruthy());
  await fireEvent.press(view.getByTestId('mail-verify-start'));
  await waitFor(() => expect(view.getByText(/DORM-ABCD2345/)).toBeTruthy());
  expect(view.getByText(/verify@example\.com/)).toBeTruthy();
  expect(view.getByText(/用 cst2509054@xmu\.edu\.my 写一封新邮件/)).toBeTruthy();
  expect(api.startMailVerify).toHaveBeenCalledWith('cst2509054@xmu.edu.my', 'register');
  api.checkMailVerify.mockResolvedValue({ expired: false, verificationCode: '654321' });
  await getQueryClient().refetchQueries({ queryKey: ['mail-verify', 'cst2509054@xmu.edu.my'] });
  await waitFor(() => expect(view.getByTestId('register-code').props.value).toBe('654321'));
  expect(view.getByTestId('mail-verify-done')).toBeTruthy();
});

it('重置密码：没发过码也能用，收到后长出验证码和新密码', async () => {
  const view = await renderApp(<ToastProvider><ResetPasswordScreen /></ToastProvider>);
  await fireEvent.changeText(view.getByTestId('reset-email'), 'CST2509054');
  await waitFor(() => expect(view.getByTestId('mail-verify-start')).toBeTruthy());
  await fireEvent.press(view.getByTestId('mail-verify-start'));
  await waitFor(() => expect(view.getByTestId('reset-code').props.value).toBe('654321'));
  expect(api.startMailVerify).toHaveBeenCalledWith('cst2509054@xmu.edu.my', 'reset_password');
  expect(view.getByTestId('reset-form-newPassword')).toBeTruthy();
});
