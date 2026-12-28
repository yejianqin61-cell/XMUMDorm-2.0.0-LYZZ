/**
 * 信箱列表的纯规则：通知类型 → 种类、同一对象的赞/评论合并、按天分段。
 * ⛔ 不 import UI 组件。
 */
import type { MessageKey } from '@/i18n';
import { daySection, type DaySection } from '@/shared/time';
import type { NotificationRow } from './notifications';

export type NoticeKind =
  | 'like' | 'comment' | 'reply' | 'follow' | 'want' | 'match' | 'chat'
  | 'announcement' | 'news' | 'registered' | 'activity' | 'deadline' | 'errand' | 'shop' | 'shopNew' | 'ban' | 'other';

const EXACT: Record<string, NoticeKind> = {
  announcement: 'announcement',
  system_announcement: 'announcement',
  campus_news_publication: 'news',
  club_follow: 'follow',
  marketplace_want: 'want',
  marketplace_chat: 'chat',
  canteen_reply: 'reply',
  canteen_review: 'comment',
  date_match: 'match',
  errand_taken: 'errand',
  shop_order_update: 'shop',
  shop_order_new: 'shopNew',
  activity_register_success: 'registered',
  activity_start_reminder: 'activity',
  activity_deadline_reminder: 'deadline',
  system_ban: 'ban',
};

export function noticeKind(type: string): NoticeKind {
  const exact = EXACT[type];
  if (exact) return exact;
  if (type === 'like' || type.endsWith('_like')) return 'like';
  if (type === 'comment' || type.endsWith('_comment')) return 'comment';
  return 'other';
}

const MODULE_LABELS: Record<string, MessageKey> = {
  treehole: 'mailbox.module.treehole',
  trending: 'mailbox.module.trending',
  campus: 'mailbox.module.campus',
  canteen: 'mailbox.module.canteen',
  marketplace: 'mailbox.module.marketplace',
  club: 'mailbox.module.club',
  handbook: 'mailbox.module.handbook',
  course_review: 'mailbox.module.courseReview',
};

export const moduleLabelKey = (module: string | null): MessageKey | null => MODULE_LABELS[module ?? ''] ?? null;

/** `rows` 按服务端顺序（新的在前），`rows[0]` 代表这张卡 */
export type NoticeGroup = { kind: NoticeKind; rows: [NotificationRow, ...NotificationRow[]] };

export type FeedItem =
  | { type: 'section'; key: string; section: DaySection }
  | { type: 'group'; key: string; group: NoticeGroup };

const GROUPABLE: ReadonlySet<NoticeKind> = new Set(['like', 'comment', 'reply']);

export function buildFeed(rows: readonly NotificationRow[], now: Date = new Date()): FeedItem[] {
  const items: FeedItem[] = [];
  const groups = new Map<string, NoticeGroup>();
  let current: DaySection | null = null;
  for (const row of rows) {
    const kind = noticeKind(row.type);
    const section = daySection(row.createdAt, now);
    const key = GROUPABLE.has(kind) && row.target.id > 0
      ? `${section}:${kind}:${row.target.type}:${row.target.id}:${row.target.available}`
      : `row:${row.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(row);
      continue;
    }
    if (section !== current) {
      current = section;
      items.push({ type: 'section', key: `section:${section}:${row.id}`, section });
    }
    const group: NoticeGroup = { kind, rows: [row] };
    groups.set(key, group);
    items.push({ type: 'group', key, group });
  }
  return items;
}
