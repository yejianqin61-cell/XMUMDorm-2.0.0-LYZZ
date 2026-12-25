import { loadNotificationClient } from '@/features/notifications/client';
import { reportLocalClassCoverage } from '@/features/push/registration';
import { getScheduleWeek } from '../../../../../shared/api/schedule';
import { resolveSemesterContext } from '../../../../../shared/config/semesters';
import { notificationPermission, REMINDER_CHANNEL_ID } from '@/features/notifications/permissions';
import { timetableIdentity } from '../cacheIdentity';
import { loadSemesterClassReminderPlan } from './runtime';
import type { ClassReminder, ReminderSemester } from './plan';
import { buildTodoReminderPlan } from './todoPlan';
import { loadActiveTodos } from '@/features/todos/todos';
import type { MoodleReminderDelivery } from '../moodle/deadlines';
import { createReminderScheduler, reminderOwnerFromScope, type NativeReminderPort, type ReminderLabels,
  type ReminderScheduleResult } from './scheduler';

const port: NativeReminderPort = {
  async getPermissionsAsync() {
    return { granted: (await notificationPermission.read()) === 'granted' };
  },
  async getAllScheduledNotificationsAsync() {
    const client = await loadNotificationClient();
    if (!client) return [];
    return (await client.getAllScheduledNotificationsAsync()).map((item) => ({
      identifier: item.identifier,
      content: { data: item.content.data as Record<string, unknown> | null | undefined },
    }));
  },
  async scheduleNotificationAsync(input) {
    const client = await loadNotificationClient();
    if (!client) throw new Error('Notifications are unavailable in this preview');
    // ⛔ 不能直接给 Date：expo-notifications 要求带 type，否则抛 TypeError，一条都排不上
    return client.scheduleNotificationAsync({
      content: { title: input.content.title, body: input.content.body, data: input.content.data },
      trigger: { type: client.SchedulableTriggerInputTypes.DATE, date: input.trigger,
        channelId: REMINDER_CHANNEL_ID },
    });
  },
  async cancelScheduledNotificationAsync(identifier) {
    const client = await loadNotificationClient();
    if (client) await client.cancelScheduledNotificationAsync(identifier);
  },
};

/** 标题 = 课名；正文 = 几点到几点 · 教室 · 还有多久 */
export function classReminderLabels(reminder: ClassReminder, labels: ReminderLabels): ReminderLabels {
  const { name, start, end, venue } = reminder.course;
  return { title: name, body: [end ? `${start}–${end}` : start, venue, labels.body].filter(Boolean).join(' · ') };
}

const scheduler = createReminderScheduler({
  port,
  getOwner: () => reminderOwnerFromScope(timetableIdentity().scope),
  getSessionEpoch: () => timetableIdentity().epoch,
});

function owner(): string | null {
  return reminderOwnerFromScope(timetableIdentity().scope);
}

export async function replaceMoodleReminders(plan: readonly { id: string; fireAt: number; title?: string }[],
  labels: ReminderLabels): Promise<MoodleReminderDelivery> {
  const current = owner();
  if (!current) return 'stale';
  const result = await scheduler.replaceDomain(current, 'moodle',
    plan.map((item) => ({ id: item.id, fireAt: item.fireAt,
      ...(item.title ? { labels: { title: item.title, body: labels.body } } : null) })), labels);
  if (result.status === 'permission-denied') return 'denied';
  if (result.status === 'stale') return 'stale';
  return result.deferred > 0 ? 'partial' : 'planned';
}

export async function clearMoodleReminders(): Promise<void> {
  const current = owner();
  if (current) await scheduler.clearDomain(current, 'moodle');
}

export async function clearReminderOwner(previousOwner: string): Promise<void> {
  await scheduler.clearOwner(previousOwner);
}

/**
 * 本机课前提醒覆盖到什么时候（原生推送 spec §4.4：本地优先，远端只补没排到的）。
 * 全排上了记半年后；只排了一部分记最后一场的上课时间；一场没排记现在。
 */
export function classCoverage(result: ReminderScheduleResult, plan: readonly { id: string; fireAt: number }[], now: number): string | null {
  if (result.status !== 'scheduled') return null;
  if (result.deferred === 0) return new Date(now + 180 * 86_400_000).toISOString();
  const scheduled = new Set(result.scheduled.filter((item) => item.domain === 'class').map((item) => item.id));
  // 提醒比上课早不到一小时：加一小时，保证最后一场算作已覆盖
  const last = Math.max(0, ...plan.filter((item) => scheduled.has(item.id)).map((item) => item.fireAt + 3_600_000));
  return new Date(last || now).toISOString();
}

let classRefreshRevision = 0;
export async function refreshClassReminders(labels: ReminderLabels): Promise<ReminderScheduleResult | null> {
  const revision = ++classRefreshRevision;
  const identity = timetableIdentity();
  const current = owner();
  if (!current) return null;
  const semester = resolveSemesterContext().semester as ReminderSemester | null;
  if (!semester) {
    return scheduler.replaceDomain(current, 'class', [], labels);
  }
  const isCurrent = () => classRefreshRevision === revision
    && timetableIdentity().epoch === identity.epoch && timetableIdentity().scope === identity.scope;
  try {
    const plan = await loadSemesterClassReminderPlan({ semester, now: new Date(), loadWeek: getScheduleWeek, isCurrent });
    if (!isCurrent()) return { status: 'stale', scheduled: [], deferred: 0 };
    const result = await scheduler.replaceDomain(current, 'class',
      plan.map((item) => ({ ...item, labels: classReminderLabels(item, labels) })), labels);
    const coveredUntil = classCoverage(result, plan, Date.now());
    if (coveredUntil) void reportLocalClassCoverage(coveredUntil);
    return result;
  } catch (error) {
    if (!isCurrent()) return { status: 'stale', scheduled: [], deferred: 0 };
    throw error;
  }
}

let todoRefreshRevision = 0;
/** 待办变了 / 回到前台时整体重排：打勾、删除、改时间都不用单独处理。读不到就保持原样。 */
export async function refreshTodoReminders(labels: ReminderLabels): Promise<ReminderScheduleResult | null> {
  const revision = ++todoRefreshRevision;
  const epoch = timetableIdentity().epoch, current = owner();
  if (!current) return null;
  const todos = await loadActiveTodos();
  if (revision !== todoRefreshRevision || epoch !== timetableIdentity().epoch) return { status: 'stale', scheduled: [], deferred: 0 };
  return scheduler.replaceDomain(current, 'todo', buildTodoReminderPlan(todos, Date.now(), labels.body), labels);
}

export function invalidateReminderSession(): void {
  classRefreshRevision += 1;
  todoRefreshRevision += 1;
  scheduler.invalidateSession();
}
