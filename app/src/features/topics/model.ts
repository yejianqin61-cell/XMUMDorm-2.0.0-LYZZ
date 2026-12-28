/** 热搜（话题由管理员在后台发布）。后端字段在这里收口，页面只拿校验过的数据。 */
import type { TreeholePostSource } from '@/features/campus/treeholePostViewModel';

export type Topic = { id: number; title: string; description: string; postCount: number };
export type TopicPost = TreeholePostSource & { topicId: number | null };

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function readTopic(value: unknown): Topic | null {
  const row = record(value);
  if (!row || !positive(row.id) || typeof row.title !== 'string' || !row.title.trim()) return null;
  return {
    id: row.id, title: row.title.trim(),
    description: typeof row.description === 'string' ? row.description.trim() : '',
    postCount: Math.max(0, Number(row.post_count) || 0),
  };
}

export function readTopics(value: unknown): Topic[] | null {
  return Array.isArray(value) ? value.flatMap((row) => readTopic(row) ?? []) : null;
}

export function readTopicPost(value: unknown): TopicPost | null {
  const row = record(value);
  if (!row || !positive(row.id) || typeof row.content !== 'string') return null;
  const author = record(row.author);
  return {
    ...(row as unknown as TreeholePostSource),
    title: null,
    like_count: Math.max(0, Number(row.like_count) || 0),
    comment_count: Math.max(0, Number(row.comment_count) || 0),
    author: author ? { ...author, nickname: typeof author.nickname === 'string' ? author.nickname : typeof author.name === 'string' ? author.name : undefined } : null,
    topicId: positive(row.topic_id) ? row.topic_id : null,
  };
}

export function readTopicPage(value: unknown): { list: TopicPost[]; hasMore: boolean } | null {
  const data = record(value);
  if (!data || !Array.isArray(data.list)) return null;
  return { list: data.list.flatMap((row) => readTopicPost(row) ?? []), hasMore: data.hasMore === true };
}
