/** 商城读接口的形状整理；认不出的形状返回 null（页面显示错误态）。 */
import type { useI18n } from '@/i18n';
import { formatWhen } from '@/shared/time';
import { getUploadUrl } from '../../../../shared/api/config';

export type Store = { id: number; slug: string; nameZh: string; nameEn: string };
export type Product = {
  id: number; category: string; nameZh: string; nameEn: string; specZh: string; specEn: string;
  descriptionZh: string; descriptionEn: string; image: string | null; priceCents: number; soldOut: boolean; stock: number;
};
export type Catalog = { store: Store; products: readonly Product[]; open: boolean; nextOpen: string; noticeZh: string; noticeEn: string };

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const count = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0);

/** 只认后端托管的图；Web 打包进去的默认图 App 没有，按缺图处理 */
export function shopImage(value: unknown): string | null {
  const path = text(value);
  if (path.startsWith('/api/shop/assets/') || path.startsWith('/uploads/')) return getUploadUrl(path);
  return /^https?:\/\//.test(path) ? path : null;
}

function readStore(raw: unknown): Store | null {
  const row = raw as Record<string, unknown> | null;
  if (!row || typeof row.id !== 'number' || !text(row.slug)) return null;
  return { id: row.id, slug: text(row.slug), nameZh: text(row.name_zh), nameEn: text(row.name_en) };
}

export function readStores(raw: unknown): readonly Store[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.map(readStore).filter((store): store is Store => store !== null);
}

export function readCatalog(raw: unknown): Catalog | null {
  const data = raw as Record<string, unknown> | null;
  const store = readStore(data?.merchant);
  if (!store || !Array.isArray(data?.products)) return null;
  const settings = data.settings as Record<string, unknown> | null | undefined;
  const products = (data.products as Record<string, unknown>[]).flatMap((row) => {
    if (typeof row?.id !== 'number' || typeof row.price_cents !== 'number') return [];
    return [{
      id: row.id, category: text(row.category), nameZh: text(row.name_zh), nameEn: text(row.name_en),
      specZh: text(row.spec_zh), specEn: text(row.spec_en), descriptionZh: text(row.description_zh), descriptionEn: text(row.description_en),
      image: shopImage(row.image_url), priceCents: row.price_cents, stock: count(row.stock),
      // 没定价的也不能买
      soldOut: Boolean(row.sold_out) || count(row.stock) === 0 || row.price_cents <= 0,
    }];
  });
  return { store, products, open: data.order_window_open === true, nextOpen: text(data.next_open_at), noticeZh: text(settings?.delivery_notice_zh), noticeEn: text(settings?.delivery_notice_en) };
}

/** 按界面语言取名称，缺了用另一种 */
export const pick = (locale: string, zh: string, en: string) => (locale === 'en' ? en || zh : zh || en);

/** 没在接单时的一句话：知道几点开始就说几点 */
export const closedMessage = ({ t, locale }: Pick<ReturnType<typeof useI18n>, 't' | 'locale'>, nextOpen: string) =>
  (nextOpen ? t('shop.opensAt', { when: formatWhen(nextOpen, locale, { clock: true }) }) : t('shop.closed'));

/** 搜索在已加载的目录里过滤，中英文名都算 */
export function matches(product: Product, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return !needle || `${product.nameZh}\n${product.nameEn}`.toLowerCase().includes(needle);
}
