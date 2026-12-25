/**
 * 新一轮-阶段3-03 · 提醒载荷并入唯一映射（先红）
 *
 * 两类输入（服务端通知目标、本地提醒载荷）必须产出**同一种结果**：
 * route / unavailable / pending / ignore。之前提醒侧另有一套 ReminderRouteResult，
 * 页面与宿主各自判断两套语义——这正是 C 证据里过判「产出同一种结果」的地方。
 */
jest.mock('@/features/tools/reminders/navigation', () => ({
  resolveClassReminderTarget: jest.fn(),
}));

import { resolveClassReminderTarget } from '@/features/tools/reminders/navigation';
import { resolveReminderTarget } from '@/features/mailbox/targets';

const resolver = resolveClassReminderTarget as jest.MockedFunction<typeof resolveClassReminderTarget>;

const ready = {
  status: 'ready' as const,
  target: {
    week: 5,
    dayOfWeek: 2,
    courseCode: 'CS 101',
    semesterId: 'sem-1',
    date: '2026-10-06',
    startTime: '08:00:00',
  },
};

beforeEach(() => resolver.mockReset());

describe('提醒载荷 → 统一结论（阶段3）', () => {
  it('可用：route，href 带周次与编码后的课程码', () => {
    resolver.mockReturnValue(ready);
    expect(resolveReminderTarget({}, 'owner')).toEqual({
      kind: 'route',
      href: '/tools/timetable?week=5&course=CS%20101&at=2-08:00',
    });
  });

  it('不是本账号：ignore，且不产生 href', () => {
    resolver.mockReturnValue({ status: 'ignored' });
    const resolution = resolveReminderTarget({}, 'owner');
    expect(resolution).toEqual({ kind: 'ignore' });
    expect(resolution).not.toHaveProperty('href');
  });

  it('过期或目标缺失：unavailable（带原因）', () => {
    resolver.mockReturnValue({ status: 'unavailable' });
    expect(resolveReminderTarget({}, 'owner')).toEqual({ kind: 'unavailable', reason: 'gone' });
  });

  it('没有当前账号：ignore，不猜', () => {
    resolver.mockReturnValue(ready);
    expect(resolveReminderTarget({}, null)).toEqual({ kind: 'ignore' });
  });
});
