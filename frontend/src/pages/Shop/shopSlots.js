/** 配送时段表单与列表的纯函数。时间一律是校园墙上时间（UTC+8）字符串，不经过浏览器时区。 */
const stripTime = label => String(label || '').replace(/ \d{2}:\d{2}-\d{2}:\d{2}$/, '');
const hhmm = value => String(value || '').slice(0, 5);
const dayNumber = date => Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) / 86400000;

/** 服务端用这个数表示「不限单量」 */
export const NO_LIMIT = 100000;

export const emptySlotDraft = {
  delivery_date: '', delivery_date_end: '', delivery_start: '', delivery_end: '',
  order_open_at: '', order_close_days: 0, order_close_time: '',
  capacity: '', label_zh: '指定日期配送', label_en: 'Specific-date delivery',
};

export function slotToDraft(slot) {
  const close = String(slot.order_close_at || '');
  return {
    id: slot.id, active_orders: slot.active_orders || 0, delivery_date: slot.delivery_date, delivery_date_end: slot.delivery_date,
    delivery_start: hhmm(slot.delivery_start), delivery_end: hhmm(slot.delivery_end),
    order_open_at: String(slot.order_open_at || '').slice(0, 16).replace(' ', 'T'),
    order_close_days: close ? dayNumber(slot.delivery_date) - dayNumber(close) : 0,
    order_close_time: close.slice(11, 16),
    capacity: slot.capacity && slot.capacity < NO_LIMIT ? slot.capacity : '',
    label_zh: stripTime(slot.label_zh), label_en: stripTime(slot.label_en),
  };
}

/** 填错时返回 [中文, 英文]，没问题返回 null。服务端会再查一遍。 */
export function slotDraftError(draft) {
  if (!draft.delivery_date || (!draft.id && !draft.delivery_date_end)) return ['请选择配送日期', 'Choose the delivery date'];
  if (!draft.delivery_start || !draft.delivery_end) return ['请填写配送开始和结束时间', 'Enter when delivery starts and ends'];
  if (!draft.order_close_time) return ['请填写截单时间', 'Enter the order cutoff time'];
  if (!draft.id && draft.delivery_date_end < draft.delivery_date) return ['结束日期不能早于开始日期', 'End date must be on or after the start date'];
  if (draft.delivery_start >= draft.delivery_end) return ['配送结束时间必须晚于开始时间', 'Delivery must end after it starts'];
  if (Number(draft.order_close_days) === 0 && draft.order_close_time > draft.delivery_end) return ['截单不能晚于配送结束', 'Orders must close before delivery ends'];
  return null;
}

export const activeOrderTotal = slots => slots.reduce((sum, slot) => sum + (slot.active_orders || 0), 0);

export const SLOT_STATES = {
  open: ['接单中', 'Taking orders'], upcoming: ['未开始接单', 'Not open yet'],
  paused: ['已暂停接单', 'Paused'], closed: ['已截单', 'Closed'],
};

export const shortTime = value => String(value || '').slice(5, 16);
