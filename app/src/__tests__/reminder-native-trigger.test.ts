/**
 * 上课提醒交给系统的 trigger 必须是 expo-notifications 认的形状。
 * 调度器的单测用的是假端口，曾经漏掉这一层：直接给 Date 会抛 TypeError，一条提醒都排不上。
 */
import { hasValidTriggerObject } from 'expo-notifications/build/hasValidTriggerObject';

const mockSchedule = jest.fn(async (_input: { trigger: unknown }) => 'native-id');
jest.mock('@/features/notifications/client', () => ({
  loadNotificationClient: async () => ({
    SchedulableTriggerInputTypes: { DATE: 'date' },
    getAllScheduledNotificationsAsync: async () => [],
    scheduleNotificationAsync: mockSchedule,
    cancelScheduledNotificationAsync: async () => undefined,
  }),
}));
jest.mock('@/features/notifications/permissions', () => ({
  REMINDER_CHANNEL_ID: 'reminders',
  notificationPermission: { read: async () => 'granted' },
}));
jest.mock('@/features/push/registration', () => ({ reportLocalClassCoverage: jest.fn() }));
jest.mock('@/features/tools/cacheIdentity', () => ({
  timetableIdentity: () => ({ scope: 'user:1', epoch: 1, persist: false }),
}));

import { replaceMoodleReminders } from '@/features/tools/reminders/native';

it('用带 type 的日期 trigger 排系统通知', async () => {
  const fireAt = Date.now() + 3_600_000;
  await expect(replaceMoodleReminders([{ id: 'a', fireAt }], { title: 't', body: 'b' })).resolves.toBe('planned');
  const { trigger } = mockSchedule.mock.calls[0][0];
  expect(hasValidTriggerObject(trigger as never)).toBe(true);
  expect(trigger).toEqual({ type: 'date', date: new Date(fireAt), channelId: 'reminders' });
});
