import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { DateScreen } from '@/features/date/DateScreen';
import { splitTags } from '@/features/date/model';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: true }) }));
const mockApi = { listDateCards: jest.fn(), sayHiToDateCard: jest.fn() };
jest.mock('../../../shared/api/date', () => ({
  DATE_LOOKING_FOR: ['friends', 'study', 'activity', 'dating'],
  isNeedProfileError: (error: { status?: number }) => error?.status === 403,
  listDateCards: (...args: unknown[]) => mockApi.listDateCards(...args),
  sayHiToDateCard: (...args: unknown[]) => mockApi.sayHiToDateCard(...args),
  getMyDateProfile: jest.fn(async () => null), saveMyDateProfile: jest.fn(), deleteMyDateProfile: jest.fn(), listDateMatches: jest.fn(), blockDateUser: jest.fn(),
}));

beforeEach(() => { mockApi.listDateCards.mockReset(); mockApi.sayHiToDateCard.mockReset(); });

it('标签按空格和逗号分开并去重', () => {
  expect(splitTags('高数 自习，高数')).toEqual(['高数', '自习']);
});

it('没有名片时引导去写', async () => {
  mockApi.listDateCards.mockRejectedValue({ status: 403 });
  const view = await renderApp(<DateScreen />);
  await waitFor(() => expect(view.getByTestId('date-need-card')).toBeTruthy());
});

it('打招呼后卡片收起，匹配时提示', async () => {
  mockApi.listDateCards.mockResolvedValue({ list: [{ user: { id: 9, name: '小雨', level: 3 }, intro: '图书馆常客', tags: ['高数'], looking_for: 'study' }], hasMore: false });
  mockApi.sayHiToDateCard.mockResolvedValue({ matched: true });
  const view = await renderApp(<DateScreen />);
  await waitFor(() => expect(view.getByTestId('date-card-9')).toBeTruthy());
  await fireEvent.press(view.getByTestId('date-hi-9'));
  await waitFor(() => expect(view.getByText('你们匹配了')).toBeTruthy());
  expect(view.queryByTestId('date-card-9')).toBeNull();
});
