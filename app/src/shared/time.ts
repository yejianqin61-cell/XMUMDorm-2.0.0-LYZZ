/**
 * 全 App 唯一的时间写法（所有者 2026-12-24：时间戳都要可读）。
 *
 * 刚刚 / 5 分钟前 / 今天 14:30 / 昨天 14:30 / 明天 14:30 / 12月24日 / 2025年12月24日。
 * ⛔ 页面里不要再自己 `toLocaleString` 或切字符串（`time-format.test.ts` 守着）。
 */
export type TimeLocale = 'zh' | 'en';
export type WhenOptions = {
  /** 更早/更晚的日子也带时分（详情页、截止时间） */
  clock?: boolean;
  /** 只要日期（注销日、屏蔽日、假期） */
  dateOnly?: boolean;
  now?: Date;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

function parse(value: string | number | Date): Date | null {
  if (typeof value !== 'string') { const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date; }
  // 纯日期按本地日历读（⛔ 别被当成 UTC 零点挪一天）
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatWhen(value: string | number | Date | null | undefined, locale: TimeLocale, options: WhenOptions = {}): string {
  if (value === null || value === undefined || value === '') return '';
  const date = parse(value);
  if (date === null) return '';
  const now = options.now ?? new Date();
  const zh = locale === 'zh';
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const calendar = zh
    ? `${sameYear ? '' : `${date.getFullYear()}年`}${date.getMonth() + 1}月${date.getDate()}日`
    : `${date.getDate()} ${MONTHS[date.getMonth()]}${sameYear ? '' : ` ${date.getFullYear()}`}`;
  if (options.dateOnly) return calendar;

  const ago = now.getTime() - date.getTime();
  if (ago >= 0 && ago < 60_000) return zh ? '刚刚' : 'Just now';
  if (ago >= 0 && ago < 3_600_000) {
    const minutes = Math.floor(ago / 60_000);
    return zh ? `${minutes} 分钟前` : `${minutes} min ago`;
  }
  if (days === 0) return `${zh ? '今天' : 'Today'} ${clock}`;
  if (days === -1) return `${zh ? '昨天' : 'Yesterday'} ${clock}`;
  if (days === 1) return `${zh ? '明天' : 'Tomorrow'} ${clock}`;
  return options.clock ? `${calendar} ${clock}` : calendar;
}

export type DaySection = 'today' | 'yesterday' | 'earlier';

/** 列表分段用：今天 / 昨天 / 更早（解析不了的归更早） */
export function daySection(value: string | null, now: Date = new Date()): DaySection {
  const date = value ? parse(value) : null;
  if (!date) return 'earlier';
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : 'earlier';
}

/** `2026-12` → 2026年12月 / Dec 2026（只知道到月的信息，如加入时间） */
/** 日期块用的「日 + 月份」两行；解析不了返回 null */
export function dayAndMonth(value: string | null, locale: TimeLocale): { day: string; month: string } | null {
  const date = value ? parse(value) : null;
  if (!date) return null;
  return { day: pad(date.getDate()), month: locale === 'zh' ? `${date.getMonth() + 1}月` : MONTHS[date.getMonth()] };
}

export function formatMonth(value: string, locale: TimeLocale): string {
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  return locale === 'zh' ? `${match[1]}年${Number(match[2])}月` : `${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}
