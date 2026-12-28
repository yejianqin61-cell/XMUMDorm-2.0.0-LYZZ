/** 隔 5 分钟以上（或第一条）才再显示一次时间。乐观显示的那条还没有时间。 */
export const TIME_GAP_MS = 5 * 60_000;

export function showsTime(previous: string | null | undefined, current: string | null): boolean {
  if (!current) return false;
  if (!previous) return true;
  return new Date(current.replace(' ', 'T')).getTime() - new Date(previous.replace(' ', 'T')).getTime() > TIME_GAP_MS;
}
