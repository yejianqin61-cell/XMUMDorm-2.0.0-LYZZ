/** 交友读形状；认不出返回 null（显示错误态）。 */
type Row = Record<string, unknown>;
const row = (value: unknown): Row | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null);
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.flatMap((item) => (row(item) ? [item as Row] : [])) : []);
const tags = (value: unknown) => (Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : []);

export const TAG_MAX = 6;
export const TAG_LEN = 12;

export type DateCard = { userId: number; name: string; avatar: string | null; level: number; intro: string; tags: readonly string[]; lookingFor: string; contact: string; matchedAt: string | null };

function readCard(item: Row): DateCard | null {
  const user = row(item.user);
  const userId = Number(user?.id);
  if (!(userId > 0)) return null;
  return {
    userId, name: str(user?.name), avatar: str(user?.avatar) || null, level: Number(user?.level) || 1,
    intro: str(item.intro), tags: tags(item.tags), lookingFor: str(item.looking_for), contact: str(item.contact), matchedAt: str(item.matched_at) || null,
  };
}

export function readCards(raw: unknown): { cards: readonly DateCard[]; cursor: string | null } | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.list)) return null;
  return {
    cards: rows(data.list).map(readCard).filter((card): card is DateCard => card !== null),
    cursor: data.hasMore === true ? str(data.nextCursor) || null : null,
  };
}

export type MyCard = { intro: string; contact: string; lookingFor: string; tags: readonly string[]; visible: boolean };
export const emptyCard: MyCard = { intro: '', contact: '', lookingFor: 'friends', tags: [], visible: true };
/** 没有名片时服务端给空（请求层会退成整个响应体），按「没有」处理 */
export function readMyCard(raw: unknown): MyCard | null {
  const data = row(raw);
  if (!data || typeof data.intro !== 'string') return null;
  return { intro: data.intro, contact: str(data.contact), lookingFor: str(data.looking_for) || 'friends', tags: tags(data.tags), visible: data.visible !== false };
}

/** 一个输入框里用空格或逗号分隔标签 */
export const splitTags = (text: string): string[] => [...new Set(text.split(/[\s,，、]+/).filter(Boolean))];
