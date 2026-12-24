import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';

jest.mock('../../../shared/api/clubs', () => ({ getActivityRegistrationStatus: jest.fn(), setActivityReminder: jest.fn(async () => ({})) }));

const api = require('../../../shared/api/clubs') as { getActivityRegistrationStatus: jest.Mock; setActivityReminder: jest.Mock };
const { ActivityReminderSwitch } = require('@/features/clubs/ActivityReminderSwitch') as typeof import('@/features/clubs/ActivityReminderSwitch');
const { classCoverage } = require('@/features/tools/reminders/native') as typeof import('@/features/tools/reminders/native');

it('提醒我默认关闭，打开后调接口', async () => {
  api.getActivityRegistrationStatus.mockResolvedValue({ reminding: false, deadline: new Date(Date.now() + 3 * 86_400_000).toISOString() });
  const view = await renderApp(<ActivityReminderSwitch activityId={3} registered={false} />);
  await waitFor(() => expect(view.getByTestId('club-activity-remind')).toBeTruthy());
  await fireEvent(view.getByLabelText('提醒我'), 'valueChange', true);
  expect(api.setActivityReminder).toHaveBeenCalledWith(3, true);
});

it('覆盖范围：全排上记很远，部分排上记最后一场，没排记现在', () => {
  const now = Date.parse('2026-09-01T00:00:00Z');
  const plan = [{ id: 'a', fireAt: now + 1000 }, { id: 'b', fireAt: now + 2000 }];
  const item = (id: string) => ({ domain: 'class' as const, id, notificationId: id });
  expect(classCoverage({ status: 'scheduled', scheduled: [item('a'), item('b')], deferred: 0 }, plan, now)! > '2027-01-01').toBe(true);
  expect(classCoverage({ status: 'scheduled', scheduled: [item('a')], deferred: 1 }, plan, now)).toBe(new Date(now + 1000 + 3_600_000).toISOString());
  expect(classCoverage({ status: 'scheduled', scheduled: [], deferred: 2 }, plan, now)).toBe(new Date(now).toISOString());
  expect(classCoverage({ status: 'permission-denied', scheduled: [], deferred: 2 }, plan, now)).toBeNull();
});
