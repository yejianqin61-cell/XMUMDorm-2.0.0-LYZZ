import { buildTodoReminderPlan } from '@/features/tools/reminders/todoPlan';
import { createReminderScheduler, TODO_CAPACITY, type NativeReminderRequest } from '@/features/tools/reminders/scheduler';
import { resolveReminderTarget } from '@/features/mailbox/targets';
import type { Todo } from '@/features/todos/todos';

const now = Date.parse('2026-12-25T00:00:00Z'); // 吉隆坡 08:00
const todo = (over: Partial<Todo>): Todo => ({ id: 1, title: '交报告', description: '', priority: 0,
  dueDate: '2026-12-25', dueTime: '15:00', completed: false, listType: 'personal', ...over });

it('fires half an hour before the set time in school time, titled with the todo', () => {
  expect(buildTodoReminderPlan([todo({})], now, '还有 30 分钟')).toEqual([
    { id: 'todo:1', fireAt: Date.parse('2026-12-25T06:30:00Z'), labels: { title: '交报告', body: '还有 30 分钟' } }]);
});

it('skips completed, past and undated or untimed todos', () => {
  expect(buildTodoReminderPlan([todo({ completed: true }), todo({ dueTime: '08:20' }), todo({ dueTime: null }),
    todo({ dueDate: null })], now, '')).toEqual([]);
});

it('still has room for todos when a semester of classes has filled the shared slots', async () => {
  const requests: NativeReminderRequest[] = [];
  const scheduler = createReminderScheduler({ getOwner: () => 'user:1', getSessionEpoch: () => 1, now: () => new Date(now), port: {
    getPermissionsAsync: async () => ({ granted: true }),
    getAllScheduledNotificationsAsync: async () => [...requests],
    scheduleNotificationAsync: async ({ content }) => { const identifier = String(requests.length); requests.push({ identifier, content }); return identifier; },
    cancelScheduledNotificationAsync: async (id) => { requests.splice(requests.findIndex((item) => item.identifier === id), 1); },
  } });
  const plan = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, fireAt: now + (i + 1) * 60_000 }));
  const labels = { title: 'T', body: 'B' };
  expect((await scheduler.replaceDomain('user:1', 'class', plan('c', 80), labels)).scheduled).toHaveLength(50);
  expect((await scheduler.replaceDomain('user:1', 'todo', plan('t', 20), labels)).scheduled).toHaveLength(TODO_CAPACITY);
  // 反过来，待办也不占上课提醒的名额
  expect((await scheduler.replaceDomain('user:1', 'class', plan('c', 80), labels)).scheduled).toHaveLength(50);
});

it('opens the todo list from the notification, only for its own account', () => {
  const data = { dormReminder: 'phase3-v1', domain: 'todo', owner: 'user:1' };
  expect(resolveReminderTarget(data, 'user:1')).toEqual({ kind: 'route', href: '/tools/todos' });
  expect(resolveReminderTarget(data, 'user:2')).toEqual({ kind: 'ignore' });
});
