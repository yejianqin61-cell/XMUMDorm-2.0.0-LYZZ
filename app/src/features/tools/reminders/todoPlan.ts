import { parseYmd } from '../../../../../shared/config/semesters';
import type { Todo } from '@/features/todos/todos';
import type { ReminderTime } from './scheduler';

const SCHOOL_OFFSET_MS = 8 * 60 * 60 * 1000;
export const TODO_LEAD_MS = 30 * 60 * 1000;

/** 日期和时间都设了、还没打勾的待办 → 提前半小时提醒；通知标题就是待办标题。 */
export function buildTodoReminderPlan(todos: readonly Todo[], now: number, body: string): readonly ReminderTime[] {
  return todos.flatMap((todo) => {
    const date = todo.dueDate ? parseYmd(todo.dueDate) : null;
    const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(todo.dueTime ?? '');
    if (todo.completed || !date || !time) return [];
    const fireAt = date.ms + (Number(time[1]) * 60 + Number(time[2])) * 60_000 - SCHOOL_OFFSET_MS - TODO_LEAD_MS;
    return fireAt > now ? [{ id: `todo:${todo.id}`, fireAt, labels: { title: todo.title, body } }] : [];
  }).sort((a, b) => a.fireAt - b.fireAt);
}
