/** issue 161：两步注册。第 1 步就核对验证码；服务端失败指到字段；来回不丢已填内容。 */
import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { RegisterScreen } from '@/features/auth/RegisterScreen';
import { zh } from '@/i18n';
import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => {
  const router = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useNavigation: () => ({ dispatch: jest.fn(), addListener: () => () => undefined }) };
});
jest.mock('../../../shared/api/auth', () => ({ register: jest.fn(), sendVerificationCode: jest.fn(), verifyRegisterCode: jest.fn() }));
jest.mock('@/features/auth/session', () => ({
  useSession: () => ({
    status: 'signedOut',
    register: async (body: unknown) => {
      const result = await require('../../../shared/api/auth').register(body);
      return result.success ? { ok: true } : { ok: false, code: result.code, error: { kind: 'validation' } };
    },
  }),
}));
const api = require('../../../shared/api/auth') as Record<string, jest.Mock>;

async function fillFirstStep() {
  const view = await renderApp(<RegisterScreen />);
  await fireEvent.changeText(view.getByTestId('register-email'), 'a@xmu.edu.my');
  await fireEvent.changeText(view.getByTestId('register-code'), '123456');
  await fireEvent.press(view.getByTestId('register-form-submit'));
  return view;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await require('@/shared/storage').removeItem('draft:auth:register-email');
  await require('@/shared/storage').removeItem('draft:auth:register');
});

it.each([true, false])('只填学号发码（成功=%s）：发到完整邮箱，成功才写明发到哪里', async (success) => {
  api.sendVerificationCode.mockResolvedValue({ success });
  const view = await renderApp(<RegisterScreen />);
  await fireEvent.changeText(view.getByTestId('register-email'), 'CST2509054');
  await fireEvent.press(view.getByTestId('register-send-code'));
  await waitFor(() => expect(view.getByTestId(success ? 'register-code-sent' : 'register-send-failed')).toBeTruthy());
  expect(api.sendVerificationCode).toHaveBeenCalledWith('cst2509054@xmu.edu.my', '');
  if (success) expect(view.getByText(/cst2509054@xmu\.edu\.my/)).toBeTruthy();
  else expect(view.queryByTestId('register-code-sent')).toBeNull();
});

it('验证码通过进第 2 步，返回后邮箱和验证码还在', async () => {
  api.verifyRegisterCode.mockResolvedValue({ success: true });
  const view = await fillFirstStep();
  await waitFor(() => expect(view.getByTestId('register-username')).toBeTruthy());
  expect(api.verifyRegisterCode).toHaveBeenCalledWith('a@xmu.edu.my', '123456');
  await fireEvent.press(view.getByTestId('register-back'));
  await waitFor(() => expect(view.getByTestId('register-email').props.value).toBe('a@xmu.edu.my'));
  expect(view.getByTestId('register-code').props.value).toBe('123456');
});

it.each([
  ['CODE_WRONG', 'auth.codeWrong'],
  ['CODE_EXPIRED', 'auth.codeExpired'],
  ['EMAIL_TAKEN', 'auth.emailTaken'],
] as const)('%s 停在第 1 步并说明原因', async (code, key) => {
  api.verifyRegisterCode.mockResolvedValue({ success: false, code });
  const view = await fillFirstStep();
  await waitFor(() => expect(view.getAllByText(new RegExp(zh[key])).length).toBeGreaterThan(0));
  expect(view.queryByTestId('register-username')).toBeNull();
});

it('用户名被占：留在第 2 步并在用户名处提示', async () => {
  api.verifyRegisterCode.mockResolvedValue({ success: true });
  api.register.mockResolvedValue({ success: false, code: 'USERNAME_TAKEN' });
  const view = await fillFirstStep();
  await waitFor(() => expect(view.getByTestId('register-username')).toBeTruthy());
  await fireEvent.changeText(view.getByTestId('register-username'), 'taken');
  await fireEvent.changeText(view.getByTestId('register-password'), 'secret1');
  await fireEvent.press(view.getByTestId('register-form-submit'));
  await waitFor(() => expect(view.getAllByText(new RegExp(zh['auth.usernameTaken'])).length).toBeGreaterThan(0));
  expect(view.getByTestId('register-username').props.value).toBe('taken');
});
