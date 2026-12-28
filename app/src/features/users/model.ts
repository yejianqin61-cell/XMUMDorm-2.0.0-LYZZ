/** 他人主页与关注列表的读形状；认不出返回 null（显示错误态）。 */
type Row = Record<string, unknown>;
const row = (value: unknown): Row | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null);
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.flatMap((item) => (row(item) ? [item as Row] : [])) : []);

export type ProfilePost = { id: number; content: string; createdAt: string | null; likes: number; comments: number };
export type Profile = {
  id: number; name: string; avatar: string | null; dormId: string; level: number; college: string; grade: string;
  posts: number; followers: number; followingCount: number; following: boolean; blocked: boolean;
  list: readonly ProfilePost[]; hasMore: boolean;
};

export function readProfile(raw: unknown): Profile | null {
  const data = row(raw);
  const user = row(data?.user);
  const stats = row(data?.stats);
  if (!data || !user || !num(user.id)) return null;
  const campus = row(data.campus_identity);
  return {
    id: num(user.id), name: str(user.nickname).trim() || str(user.username), avatar: str(user.avatar) || null,
    dormId: str(user.dorm_id), level: num(user.level) || 1, college: str(campus?.college), grade: str(campus?.grade),
    posts: num(stats?.post_count), followers: num(stats?.follower_count), followingCount: num(stats?.following_count),
    following: row(data.viewer)?.is_following === true, blocked: data.is_blocked === true,
    // 正文是富文本：列表只取纯文字
    list: rows(data.posts).map((post) => ({
      id: num(post.id), content: str(post.content).replace(/<[^>]*>/g, ' ').replace(/!\[.*?\]\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim(),
      createdAt: str(post.created_at) || null, likes: num(post.like_count), comments: num(post.comment_count),
    })),
    hasMore: data.hasMore === true,
  };
}

export type Person = { id: number; name: string; username: string; avatar: string | null; following: boolean };
export function readPeople(raw: unknown): { people: readonly Person[]; hasMore: boolean } | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.users)) return null;
  return {
    people: rows(data.users).map((user) => ({
      id: num(user.id), name: str(user.nickname).trim() || str(user.username), username: str(user.username),
      avatar: str(user.avatar) || null, following: row(user.viewer)?.following === true,
    })),
    hasMore: data.hasMore === true,
  };
}
