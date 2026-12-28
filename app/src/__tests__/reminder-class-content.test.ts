/**
 * 上课提醒从排期到点开的完整一条链：
 * 通知写明课名 / 时间 / 教室；带出去的载荷，用真实的归属算法和映射能落回那节课。
 * （原来每一层各测各的、归属值又是编的，所以「点开必失效」没被发现。）
 */
import { classReminderLabels } from '@/features/tools/reminders/native';
import { buildClassReminderPlan } from '@/features/tools/reminders/plan';
import { reminderOwnerFromScope } from '@/features/tools/reminders/scheduler';
import { resolveReminderTarget } from '@/features/mailbox/targets';
import { focusMeeting, parseFocusAt } from '@/features/tools/timetableFocus';
import { resolveSemesterContext } from '../../../shared/config/semesters';
import type { ReminderSemester } from '@/features/tools/reminders/plan';
import type { TimetableWeek } from '@/features/tools/timetable';

const now = new Date('2026-12-25T01:00:00Z');
beforeEach(() => { jest.useFakeTimers({ now }); });
afterEach(() => { jest.useRealTimers(); });
const course = { courseCode: 'CST108', courseName: 'Data Structures', credit: 4, lecturer: 'Dr Lim', dayOfWeek: 5,
  startTime: '15:00:00', endTime: '17:00:00', venue: 'A3#204' };

it('names the class, time and room, and the tap lands on that very class', () => {
  const context = resolveSemesterContext(now);
  const week = { week: context.week, currentWeek: context.week, totalWeeks: 14, days: { 5: [course] } } as unknown as TimetableWeek;
  const [reminder] = buildClassReminderPlan({ semester: context.semester as ReminderSemester, weeks: [week], now });
  expect(classReminderLabels(reminder, { title: '上课提醒', body: '30 分钟后上课' }))
    .toEqual({ title: 'Data Structures', body: '15:00–17:00 · A3#204 · 30 分钟后上课' });

  const owner = reminderOwnerFromScope('user:7:semester:2026-09');
  const route = resolveReminderTarget({ dormReminder: 'phase3-v1', domain: 'class', owner, target: reminder.target }, owner);
  expect(route).toEqual({ kind: 'route', href: `/tools/timetable?week=${context.week}&course=CST108&at=5-15:00` });
  expect(focusMeeting(week, 'CST108', parseFocusAt('5-15:00'))).toBe(course);
  // 课改了时间：停在那一周，不开错课
  expect(focusMeeting(week, 'CST108', '5-14:00')).toBeNull();
});

it('leaves the room out when the timetable has none', () => {
  const reminder = { course: { name: 'X', start: '09:00', end: null, venue: null } } as never;
  expect(classReminderLabels(reminder, { title: '', body: '30 分钟后上课' }).body).toBe('09:00 · 30 分钟后上课');
});
