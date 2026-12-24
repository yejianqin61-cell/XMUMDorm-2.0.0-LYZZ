/** 二手详情的卖家摘要与留言（issue 176）。后端没跑迁移或是旧版本时字段缺失，一律当作没有。 */
type Row = Record<string, unknown>;
const row = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {});
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

export type MarketSocial = {
  likesCount: number | null;
  liked: boolean;
  sellerAvatar: string | null;
  onSale: number | null;
  sold: number | null;
  /** `YYYY-MM` */
  joined: string | null;
};

export function readMarketSocial(detail: unknown): MarketSocial {
  const data = row(detail), seller = row(data.sellerInfo);
  return {
    likesCount: count(data.likes_count),
    liked: row(data.viewer).liked === true,
    sellerAvatar: text(seller.avatar),
    onSale: count(seller.on_sale_count),
    sold: count(seller.sold_count),
    joined: text(seller.joined_at)?.slice(0, 7) ?? null,
  };
}

export type MarketComment = { id: number; content: string; name: string | null; avatar: string | null; isSeller: boolean; canDelete: boolean };

export function readMarketComments(value: unknown): readonly MarketComment[] {
  const list = row(value).list;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const item = row(entry), author = row(item.author);
    if (typeof item.id !== 'number' || typeof item.content !== 'string') return [];
    return [{ id: item.id, content: item.content, name: text(author.name), avatar: text(author.avatar), isSeller: item.is_seller === true, canDelete: item.can_delete === true }];
  });
}
