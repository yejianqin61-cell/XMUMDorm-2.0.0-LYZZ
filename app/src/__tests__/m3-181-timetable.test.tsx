import * as React from 'react';
import { notificationPermission } from '@/features/notifications/permissions';
import { TimetableGrid } from '@/proto/P11';
import { weekScrollOffset } from '@/features/tools/TimetableScreen';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderApp } from './helpers/renderApp';
import { ToastProvider } from '@/components/ui/Toast';
import ImportScreen from '@/app/tools/schedule-import';
import { clearNamespace, getItem } from '@/shared/storage';
import { draftKeyFor } from '@/components/ui/Form';
import { timetableIdentity } from '@/features/tools/cacheIdentity';
import * as scheduleApi from '../../../shared/api/schedule';
import { usePreventRemove } from 'expo-router/react-navigation';

const mockDispatch = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: mockDispatch }), useLocalSearchParams: () => ({}), useRouter: () => ({ push: jest.fn(), back: mockBack, canGoBack: () => true, replace: jest.fn() }) }));
jest.mock('expo-router/react-navigation', () => ({ usePreventRemove: jest.fn() }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ handleAuthFailure: async (error: unknown) => error }) }));
jest.mock('@/features/mailbox/useUnread', () => ({ useMailboxBadge: () => ({ unreadCount: 0, onMailboxPress: jest.fn() }) }));
jest.mock('@/features/notifications/permissions', () => ({ notificationPermission: { read: jest.fn(async () => 'undetermined'), request: jest.fn(async () => 'granted'), openSettings: jest.fn() } }));
jest.mock('@/features/tools/reminders/importRefresh', () => ({ refreshRemindersAfterTimetableImport: jest.fn(async () => undefined) }));
jest.mock('../../../shared/api/schedule', () => ({ previewScheduleImport: jest.fn(), commitScheduleImport: jest.fn() }));
const api = jest.mocked(scheduleApi);
const hook = jest.mocked(usePreventRemove);
const text = 'Course\tCS101\tAlgorithms\tMonday\t08:00';
const lastGuard = () => hook.mock.calls[hook.mock.calls.length - 1];
const renderImport = () => renderApp(<ToastProvider><ImportScreen /></ToastProvider>);
const importDraftKey = () => draftKeyFor(`schedule-import-${timetableIdentity().scope}`);
beforeEach(async () => { await clearNamespace(); jest.clearAllMocks(); mockBack.mockReset(); api.previewScheduleImport.mockResolvedValue({ courses: [{ course_code: 'CS101', course_name: 'Algorithms' }], meetings: [], errors: [] }); api.commitScheduleImport.mockResolvedValue({}); });

it.each([['开启上课提醒', 1], ['以后再说', 0]])('首次导入成功后再问提醒：点「%s」', async (answer, requests) => {
  const view = await renderImport();
  await fireEvent.changeText(view.getByLabelText(/粘贴/), text);
  await fireEvent.press(view.getByTestId('import-preview'));
  await waitFor(() => expect(view.getByTestId('import-preview-list')).toBeTruthy());
  expect(view.queryByText('上课前 30 分钟提醒你？')).toBeNull();
  await fireEvent.press(view.getByTestId('import-commit'));
  await fireEvent.press(view.getByText('覆盖'));
  await waitFor(() => expect(view.getByText('上课前 30 分钟提醒你？')).toBeTruthy());
  expect(mockBack).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText(answer));
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(notificationPermission.request).toHaveBeenCalledTimes(requests);
});

it('当前周画时间线，翻到别的周不画', async () => {
  const week = { week: 3, currentWeek: 3, totalWeeks: 20, days: { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] } };
  const view = await renderApp(<><TimetableGrid testID="now" week={week} nowMinutes={10 * 60} /><TimetableGrid testID="other" week={week} nowMinutes={null} /></>);
  expect(view.getByTestId('now-now')).toBeTruthy();
  expect(view.queryByTestId('other-now')).toBeNull();
});

it('选中周居中，首尾两端不越界', () => {
  expect(weekScrollOffset({ x: 480, width: 40 }, 300, 560)).toBe(260);
  expect(weekScrollOffset({ x: 0, width: 40 }, 300, 560)).toBe(0);
  expect(weekScrollOffset({ x: 240, width: 40 }, 300, 560)).toBe(110);
});
