/** 马来语进度：只存在手机里。存档结构与网页一致（`shared/malay/engine/progress.js`）。 */
import * as React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { achievementDefs } from '../../../../shared/malay/engine/achievements';
import { cloneStats, defaultState, migrate, recordAnswer, today, yesterday } from '../../../../shared/malay/engine/progress';

export type Progress = {
  xp: number; todayXp: number; streak: number; hearts: number; lastDay: string; lessonsDone: number;
  done: Record<string, { xp: number; at: number }>; ach: Record<string, boolean>; stats: unknown;
};

const KEY = 'xmumdorm:malay:v1';
let current: Progress | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const load = () => (loading ??= AsyncStorage.getItem(KEY).then(
  (raw) => { current = migrate(raw ? JSON.parse(raw) : null) as Progress; },
  () => { current = defaultState() as Progress; },
).catch(() => { current = defaultState() as Progress; }).then(() => listeners.forEach((l) => l())));

export function updateProgress(change: (state: Progress) => Progress): void {
  if (!current) return;
  current = change(current);
  void AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
  listeners.forEach((l) => l());
}

export function useProgress(): Progress | null {
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    listeners.add(force);
    void load().then(force);
    return () => { listeners.delete(force); };
  }, []);
  return current;
}

/** 记一次作答（错题本 / 易混淆 / 间隔复习）；答错扣一次机会 */
export function answered(ms: string | null, correct: boolean, chosen: string | null, kind: string): void {
  updateProgress((state) => {
    const stats = cloneStats(state.stats);
    if (ms) recordAnswer(stats, ms, correct, chosen, kind, Date.now());
    return { ...state, stats, hearts: correct ? state.hearts : Math.max(0, state.hearts - 1) };
  });
}

/** 结算：经验值、连续天数、完成标记、成就（与网页同一套规则） */
export function settle(lessonId: string, practice: boolean, wrong: number): number {
  const xp = 10 + (wrong === 0 ? 5 : 0);
  updateProgress((state) => {
    const done = practice ? state.done : { ...state.done, [lessonId]: { xp, at: Date.now() } };
    const day = today() as string;
    const next: Progress = {
      ...state, done, hearts: 5, lastDay: day,
      xp: state.xp + xp,
      todayXp: (state.lastDay === day ? state.todayXp : 0) + xp,
      lessonsDone: Object.keys(done).length,
      streak: state.lastDay === day ? state.streak : state.lastDay === yesterday() ? state.streak + 1 : 1,
    };
    const ach = { ...state.ach };
    for (const item of achievementDefs(next) as { id: string; ok: boolean }[]) if (item.ok) ach[item.id] = true;
    return { ...next, ach };
  });
  return xp;
}

/** 测试用 */
export function resetMalayStore(): void {
  current = null;
  loading = null;
}
