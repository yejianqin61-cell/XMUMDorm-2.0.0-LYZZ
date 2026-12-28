import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { CalendarScreen } from '@/features/tools/CalendarScreen';
import { localYmd } from '../../../shared/utils/studyCalendar';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: true }) }));
jest.mock('../../../shared/api/schedule', () => ({ getScheduleWeek: jest.fn(async () => ({ days: {} })) }));
jest.mock('@/features/todos/todoApi', () => ({
  getTodos: jest.fn(async () => ({ list: [{ id: 4, title: '交实验报告', description: '', priority: 0, due_date: require('../../../shared/utils/studyCalendar').localYmd(new Date()), due_time: null, is_completed: false, list_type: 'personal' }], hasMore: false })),
}));

it('默认选中今天，列出当天待办，可去添加', async () => {
  const view = await renderApp(<CalendarScreen />);
  const today = localYmd(new Date()) as string;
  await waitFor(() => expect(view.getByTestId('calendar-todo-4')).toBeTruthy());
  expect(view.getByTestId(`calendar-day-${today}`).props.accessibilityLabel).toContain('办');
  await fireEvent.press(view.getByTestId('calendar-add'));
  expect(mockPush).toHaveBeenCalledWith('/tools/todos/new');
});
