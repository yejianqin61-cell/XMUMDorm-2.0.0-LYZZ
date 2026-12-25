import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderApp } from './helpers/renderApp';
import { clearNamespace } from '@/shared/storage';
import { WishScreen } from '@/features/wishes/WishScreen';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: jest.fn() }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: mockBack, canGoBack: () => true }) }));
jest.mock('expo-router/react-navigation', () => ({ usePreventRemove: jest.fn() }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: 'signedIn', handleAuthFailure: async () => ({ kind: 'unknown' }) }) }));
jest.mock('../../../shared/api/wishes', () => ({ submitWish: jest.fn() }));
const { submitWish } = jest.requireMock('../../../shared/api/wishes') as { submitWish: jest.Mock };

beforeEach(async () => { await clearNamespace(); mockBack.mockReset(); submitWish.mockReset().mockResolvedValue({ id: 1 }); });

it('submits a suggestion without screenshots and goes back', async () => {
  const view = await renderApp(<WishScreen />);
  await fireEvent.press(view.getByTestId('wish-kind-idea'));
  await fireEvent.changeText(view.getByLabelText(/内容/), '想要课表小组件');
  await fireEvent.press(view.getByTestId('wish-form-submit'));
  await waitFor(() => expect(submitWish).toHaveBeenCalledTimes(1));
  // RN 的 FormData 用 `_parts` 存，浏览器版可迭代
  const form = submitWish.mock.calls[0][0] as { _parts?: [string, unknown][] } & Iterable<[string, unknown]>;
  const sent = Object.fromEntries(form._parts ?? [...form]);
  expect(sent).toMatchObject({ kind: 'idea', content: '想要课表小组件' });
  expect(String(sent.client)).toContain('app ');
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
});

it('needs text, and keeps it when sending fails', async () => {
  const view = await renderApp(<WishScreen />);
  await fireEvent.press(view.getByTestId('wish-form-submit'));
  expect(submitWish).not.toHaveBeenCalled();
  submitWish.mockRejectedValue(new TypeError('network'));
  // 错误摘要里也有「内容」，取输入框那一个
  await fireEvent.changeText(view.getAllByLabelText(/内容/).find((node) => 'value' in node.props)!, '按钮点不动');
  await fireEvent.press(view.getByTestId('wish-form-submit'));
  await waitFor(() => expect(view.getByText('没有提交成功')).toBeTruthy());
  expect(view.getByDisplayValue('按钮点不动')).toBeTruthy();
  expect(mockBack).not.toHaveBeenCalled();
});
