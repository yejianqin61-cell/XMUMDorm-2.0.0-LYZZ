/** 购物车、结账与订单的读形状（issue 237）。认不出的形状返回 null，页面显示错误态。 */
import { shopImage } from './data';

type Row = Record<string, unknown>;
const row = (value: unknown): Row | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const int = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) ? value : 0);
const list = (value: unknown): Row[] => (Array.isArray(value) ? value.flatMap((item) => (row(item) ? [item as Row] : [])) : []);

export const ORDER_STATUSES = ['pending_verification', 'confirmed', 'preparing', 'delivering', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type CartLine = {
  id: number; nameZh: string; nameEn: string; image: string | null;
  priceCents: number; quantity: number; stock: number; category: string; unavailable: boolean;
};
export type Cart = { lines: readonly CartLine[]; totalCents: number };

export function readCart(raw: unknown): Cart | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.items)) return null;
  const lines = list(data.items).map((item) => {
    const stock = int(item.stock);
    return {
      id: int(item.id), nameZh: text(item.name_zh), nameEn: text(item.name_en), image: shopImage(item.image_url),
      priceCents: int(item.price_cents), quantity: int(item.quantity), stock, category: text(item.category),
      unavailable: Boolean(item.sold_out) || Boolean(item.deleted_at) || stock === 0 || int(item.price_cents) <= 0,
    };
  });
  // 售罄、下架的行不计入合计
  return { lines, totalCents: lines.reduce((sum, line) => sum + (line.unavailable ? 0 : line.priceCents * line.quantity), 0) };
}

export type Slot = { id: number; date: string; labelZh: string; labelEn: string; closeAt: string };
export type PayMethod = { id: string; nameZh: string; nameEn: string; qr: string | null; url: string | null };
export type CheckoutInfo = {
  open: boolean; nextOpen: string; slots: readonly Slot[]; methods: readonly PayMethod[]; coupons: boolean;
  /** 送水多日订购：还能预订的日子（含今天正开放的）和对应的付款方式 */
  upcoming: readonly Slot[]; upcomingMethods: readonly PayMethod[];
};

function readMethod(raw: unknown): PayMethod | null {
  const method = row(raw);
  if (!method || !text(method.id)) return null;
  const url = text(method.payment_url);
  return {
    id: text(method.id), nameZh: text(method.name_zh), nameEn: text(method.name_en),
    qr: shopImage(method.qr_url), url: url.startsWith('https://') ? url : null,
  };
}
const readMethods = (raw: unknown) => {
  let value = raw;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return []; } }
  return list(value).map(readMethod).filter((method): method is PayMethod => method !== null);
};

const readSlot = (slot: Record<string, unknown>): Slot => ({ id: int(slot.id), date: text(slot.delivery_date).slice(0, 10), labelZh: text(slot.label_zh), labelEn: text(slot.label_en), closeAt: text(slot.order_close_at) });

export function readCheckoutInfo(raw: unknown): CheckoutInfo | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.slots)) return null;
  return {
    open: data.order_window_open === true,
    nextOpen: text(data.next_open_at),
    slots: list(data.slots).map(readSlot),
    upcoming: Array.isArray(data.upcoming_slots) ? list(data.upcoming_slots).map(readSlot) : [],
    upcomingMethods: readMethods(data.upcoming_payment_methods),
    methods: readMethods(row(data.settings)?.payment_methods),
    coupons: data.coupons_enabled === true,
  };
}

export type Quote = { subtotalCents: number; discountCents: number; totalCents: number };
export function readQuote(raw: unknown): Quote | null {
  const data = row(raw);
  if (!data || int(data.total_cents) <= 0) return null;
  return { subtotalCents: int(data.subtotal_cents), discountCents: int(data.discount_cents), totalCents: int(data.total_cents) };
}

export type Address = { contact_name: string; contact: string; building: string; room: string };
export const emptyAddress: Address = { contact_name: '', contact: '', building: '', room: '' };
export function readAddress(raw: unknown): Address {
  const data = row(raw);
  return { contact_name: text(data?.contact_name), contact: text(data?.contact), building: text(data?.building), room: text(data?.room) };
}

export type OrderLine = { productId: number; nameZh: string; nameEn: string; priceCents: number; quantity: number };
export type Order = {
  id: number; status: OrderStatus; totalCents: number; createdAt: string | null; hasProof: boolean;
  lines: readonly OrderLine[]; address: Address; date: string; slotZh: string; slotEn: string; method: PayMethod | null;
  /** 优惠减免；没用券是 0 */
  discountCents: number; subtotalCents: number;
  /** 付款期限（校园时间）；空 = 不会自动取消 */
  payBy: string; cancelledBy: string; cancelReason: string; refund: 'due' | 'done' | null;
  /** 一次订多天水：还没核实的有几张、一共多少钱 */
  batch: { count: number; totalCents: number } | null;
  store: { slug: string; nameZh: string; nameEn: string; contact: string } | null;
};

export function readOrder(raw: unknown): Order | null {
  const data = row(raw);
  const status = text(data?.status) as OrderStatus;
  if (!data || !int(data.id) || !ORDER_STATUSES.includes(status)) return null;
  const slot = row(data.slot_json);
  const batch = row(data.batch);
  const store = row(data.merchant);
  const refund = text(data.refund_status);
  return {
    id: int(data.id), status, totalCents: int(data.total_cents), createdAt: text(data.created_at) || null,
    hasProof: Boolean(data.has_proof),
    lines: list(data.items_json).map((item) => ({ productId: int(item.product_id), nameZh: text(item.name_zh), nameEn: text(item.name_en), priceCents: int(item.price_cents), quantity: int(item.quantity) })),
    address: readAddress(data.address_json),
    date: text(slot?.delivery_date), slotZh: text(slot?.label_zh), slotEn: text(slot?.label_en),
    method: readMethod(row(data.payment_json)?.selected_method),
    discountCents: int(data.discount_cents), subtotalCents: int(data.subtotal_cents),
    payBy: text(data.pay_by), cancelledBy: text(data.cancelled_by), cancelReason: text(data.cancel_reason),
    refund: refund === 'due' || refund === 'done' ? refund : null,
    batch: batch && int(batch.count) > 1 ? { count: int(batch.count), totalCents: int(batch.total_cents) } : null,
    store: store && text(store.slug) ? { slug: text(store.slug), nameZh: text(store.name_zh), nameEn: text(store.name_en), contact: text(store.contact) } : null,
  };
}

export function readOrderPage(raw: unknown): { orders: readonly Order[]; hasMore: boolean } | null {
  const data = row(raw);
  if (!data || !Array.isArray(data.orders)) return null;
  return { orders: list(data.orders).map(readOrder).filter((order): order is Order => order !== null), hasMore: data.has_more === true };
}

/** 再来一单的结果里有没有少加的 */
export const reorderShort = (raw: unknown) => list(raw).some((change) => int(change.added) < int(change.requested));
