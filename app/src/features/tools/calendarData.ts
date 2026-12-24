/**
 * 学习日历（issue 229）的数据：课表、待办、Moodle 截止、假期投到月历上。
 * 月历与周次口径用 shared 里和网页共用的纯函数。
 */
import * as React from 'react';

import { getTodos } from '@/features/todos/todoApi';
import { normalizeTodos, subscribeTodos, type Todo } from '@/features/todos/todos';
import { agendaDeadlines, deadlineWhen, type AgendaDeadline } from '@/features/square/todayAgenda';
import { readMoodleCache, subscribeMoodleDataChanged } from '@/features/tools/moodle/cache';
import { getScheduleWeek } from '../../../../shared/api/schedule';
import { classesOn, teachingWeeksIn } from '../../../../shared/utils/studyCalendar';

export type CalendarClass = { key: string; start: string; end: string; name: string; venue: string };
type Cell = { ymd: string };
type WeekData = Record<number, unknown>;

/** 待办：最多翻 5 页，够一个学期用 */
export function useCalendarTodos(): { todos: readonly Todo[]; failed: boolean; reload: () => void } {
  const [state, setState] = React.useState<{ todos: readonly Todo[]; failed: boolean }>({ todos: [], failed: false });
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => subscribeTodos(() => setNonce((n) => n + 1)), []);
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const all: Todo[] = [];
        for (let page = 1; page <= 5; page++) {
          const data = normalizeTodos(await getTodos({ page, pageSize: 50 }));
          if (!data) throw new Error('Invalid todos');
          all.push(...data.list);
          if (!data.hasMore) break;
        }
        if (alive) setState({ todos: all, failed: false });
      } catch {
        if (alive) setState((previous) => ({ ...previous, failed: true }));
      }
    })();
    return () => { alive = false; };
  }, [nonce]);
  return { ...state, reload: () => setNonce((n) => n + 1) };
}

/** 本月涉及的教学周课表；部分周失败时其余照常显示 */
export function useMonthClasses(cells: readonly Cell[], enabled: boolean): { onDay: (ymd: string) => readonly CalendarClass[]; partial: boolean } {
  const weeks = teachingWeeksIn(cells as Cell[]) as number[];
  const key = weeks.join(',');
  const [data, setData] = React.useState<{ weeks: WeekData; partial: boolean }>({ weeks: {}, partial: false });

  React.useEffect(() => {
    let alive = true;
    if (!enabled || !key) { setData({ weeks: {}, partial: false }); return () => { alive = false; }; }
    void (async () => {
      const wanted = key.split(',').map(Number);
      const results = await Promise.allSettled(wanted.map((week) => getScheduleWeek(week)));
      if (!alive) return;
      const next: WeekData = {};
      results.forEach((result, index) => { if (result.status === 'fulfilled') next[wanted[index]] = result.value; });
      setData({ weeks: next, partial: results.some((result) => result.status === 'rejected') });
    })();
    return () => { alive = false; };
  }, [key, enabled]);

  return {
    partial: data.partial,
    onDay: (ymd) => (classesOn(ymd, data.weeks as never) as Record<string, unknown>[]).map((row, index) => ({
      key: `${ymd}-${index}`, start: String(row.start_time ?? '').slice(0, 5), end: String(row.end_time ?? '').slice(0, 5),
      name: String(row.course_name ?? row.course_code ?? ''), venue: String(row.venue ?? ''),
    })),
  };
}

export type CalendarDeadline = AgendaDeadline & { ymd: string; clock: string };

/** Moodle 未过期的待交事项（只读本机缓存，打开 Moodle 页才会更新） */
export function useCalendarDeadlines(now: number): { synced: boolean; deadlines: readonly CalendarDeadline[] } {
  const [generation, setGeneration] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    const unsubscribe = subscribeMoodleDataChanged(() => queueMicrotask(() => { if (active) setGeneration((n) => n + 1); }));
    return () => { active = false; unsubscribe(); };
  }, []);
  return React.useMemo(() => {
    const cache = readMoodleCache();
    return {
      synced: cache.courses.length > 0,
      deadlines: agendaDeadlines(cache.states, cache.events, cache.courses, now, 500).flatMap((item) => {
        const when = deadlineWhen(now, item.dueAt);
        return when ? [{ ...item, ymd: when.ymd, clock: when.clock }] : [];
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation 是缓存版本号
  }, [now, generation]);
}
