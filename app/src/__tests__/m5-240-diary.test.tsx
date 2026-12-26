/** 日记（issue 240）：读出来才能写；停笔自动存；换一天不串内容。 */
import * as React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';

import { DiaryScreen } from '@/features/diary/DiaryScreen';
import { getDiaryDay, getDiaryMonth, getDiaryOverview, saveDiaryDay } from '../../../shared/api/diary';
import { localYmd } from '../../../shared/utils/studyCalendar';
import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: true, identifier: 'me' }) }));
jest.mock('../../../shared/api/diary', () => ({ getDiaryDay: jest.fn(), getDiaryMonth: jest.fn(), getDiaryOverview: jest.fn(), saveDiaryDay: jest.fn() }));

const today = localYmd(new Date()) as string;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDiaryMonth).mockResolvedValue([]);
  jest.mocked(getDiaryOverview).mockResolvedValue({ sameDayPastYears: [] });
  jest.mocked(saveDiaryDay).mockResolvedValue({});
});

it('读出当天内容后才给编辑，停笔一秒后保存', async () => {
  jest.mocked(getDiaryDay).mockResolvedValue({ date: today, content: '原来写的' });
  const view = await renderApp(<DiaryScreen />);
  await waitFor(() => expect(view.getByTestId('diary-text').props.value).toBe('原来写的'));
  await fireEvent.changeText(view.getByTestId('diary-text'), '原来写的，又加了一句');
  expect(saveDiaryDay).not.toHaveBeenCalled();
  await waitFor(() => expect(saveDiaryDay).toHaveBeenCalledWith({ date: today, content: '原来写的，又加了一句' }), { timeout: 3000 });
  await waitFor(() => expect(view.getByTestId('diary-status')).toHaveTextContent('已自动保存'));
});

it('读取失败时不出现编辑框，也不会保存空白', async () => {
  jest.mocked(getDiaryDay).mockRejectedValue(new Error('offline'));
  const view = await renderApp(<DiaryScreen />);
  await waitFor(() => expect(view.getByTestId('diary-load-failed')).toBeTruthy());
  expect(view.queryByTestId('diary-text')).toBeNull();
  await act(async () => { view.unmount(); });
  expect(saveDiaryDay).not.toHaveBeenCalled();
});

it('保存失败给重试，内容还在', async () => {
  jest.mocked(getDiaryDay).mockResolvedValue({ content: '' });
  jest.mocked(saveDiaryDay).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
  const view = await renderApp(<DiaryScreen />);
  await waitFor(() => expect(view.getByTestId('diary-text')).toBeTruthy());
  await fireEvent.changeText(view.getByTestId('diary-text'), '今天');
  await waitFor(() => expect(view.getByTestId('diary-retry')).toBeTruthy(), { timeout: 3000 });
  expect(view.getByTestId('diary-text').props.value).toBe('今天');
  await act(async () => { fireEvent.press(view.getByTestId('diary-retry')); });
  await waitFor(() => expect(saveDiaryDay).toHaveBeenCalledTimes(2));
});
