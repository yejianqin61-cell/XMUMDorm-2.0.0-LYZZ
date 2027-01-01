const { pool } = require('../database');
const crypto = require('crypto');
const coupons = require('./shopCoupons');
const plainText = require('../utils/plainText');

const CATEGORIES = ['offers', 'water', 'drinks', 'noodles', 'eggs', 'groceries', 'snacks'];
const TRANSITIONS = {
  pending_verification: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'], preparing: ['delivering', 'cancelled'],
  delivering: ['completed'], completed: [], cancelled: [],
};
// 还没送完的订单：商家仍要处理，删店、改配送时间前都要看它
const ACTIVE_STATUSES = Object.keys(TRANSITIONS).filter(status => TRANSITIONS[status].length);
const ACTIVE_SQL = `status IN (${ACTIVE_STATUSES.map(status => `'${status}'`).join(',')})`;
// 商家点错时退回上一步。「确认收款」不能退：优惠券已核销，靠点之前的二次确认拦住
const STEP_BACK = { preparing: 'confirmed', delivering: 'preparing', completed: 'delivering' };
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function integer(value, min = 0, max = 100000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail('数值无效 / Invalid number');
  return value;
}
function text(value, max) {
  if (typeof value !== 'string') fail('请填写必填信息 / Required field');
  const clean = plainText(value);
  if (!clean || clean.length > max) fail('文字为空或过长 / Empty or too long');
  return clean;
}
function optionalText(value, max) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') fail('文字格式无效 / Invalid text');
  const clean = plainText(value);
  if (clean.length > max) fail('文字过长 / Text too long');
  return clean;
}
function paymentMethods(value) {
  let methods = value;
  if (typeof methods === 'string') {
    try { methods = JSON.parse(methods); } catch { return []; }
  }
  if (!Array.isArray(methods)) return [];
  return methods.filter(method => method && typeof method === 'object' && !Array.isArray(method)).map(method => {
    const normalized = {
      id: optionalText(String(method.id || ''), 40),
      name_zh: optionalText(method.name_zh, 120),
      name_en: optionalText(method.name_en, 120),
      qr_url: optionalText(method.qr_url, 500),
    };
    const paymentUrl = optionalText(method.payment_url, 1000);
    if (paymentUrl) normalized.payment_url = paymentUrl;
    return normalized;
  }).filter(method => {
    const validQr = method.qr_url && (/^\/(?!\/)[\w/.-]+$/.test(method.qr_url) || /^https:\/\//.test(method.qr_url));
    let validPaymentUrl = false;
    try { const url = new URL(method.payment_url); validPaymentUrl = url.protocol === 'https:' && !url.username && !url.password; } catch {}
    return method.id && method.name_zh && method.name_en && (validQr || validPaymentUrl)
      && (!method.payment_url || validPaymentUrl);
  });
}
const ADDRESS_FIELDS = [['contact_name', 100, '联系人', 'Name'], ['contact', 120, '联系方式', 'Contact'], ['building', 40, '宿舍楼', 'Building'], ['room', 30, '房间号', 'Room']];
function address(body) {
  return Object.fromEntries(ADDRESS_FIELDS.map(([key, max, zh, en]) => {
    const value = plainText(typeof body[key] === 'string' ? body[key] : '');
    if (!value) fail(`请填写${zh} / ${en} is required`);
    if (value.length > max) fail(`${zh}最多 ${max} 个字 / ${en} is too long`);
    return [key, value];
  }));
}
function flag(value) { if (typeof value !== 'boolean') fail('开关值无效 / Invalid flag'); return value ? 1 : 0; }
function product(body) {
  if (!CATEGORIES.includes(body.category)) fail('分类无效 / Invalid category');
  const image = text(body.image_url, 500);
  if (!/^\/(?!\/)[\w/.-]+$/.test(image) && !/^https:\/\//.test(image)) fail('图片须为本地路径或 HTTPS / Invalid image URL');
  return { category: body.category, name_zh: text(body.name_zh, 120), name_en: text(body.name_en, 120),
    spec_zh: optionalText(body.spec_zh, 120), spec_en: optionalText(body.spec_en, 120),
    description_zh: optionalText(body.description_zh, 2000), description_en: optionalText(body.description_en, 2000),
    image_url: image, price_cents: integer(body.price_cents, body.sold_out ? 0 : 1, 1000000), stock: integer(body.stock, 0, 1000000),
    sold_out: flag(body.sold_out), is_demo: flag(body.is_demo ?? false) };
}
// All slot times use campus wall clock explicitly, independent of server timezone.
function campusNow() { return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Singapore' }); }
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** DATETIME 存的是校园墙上时间；mysql2 按进程时区读成 Date，用本地分量还原 */
function wallClock(value) {
  if (value == null || value === '') return null;
  if (!(value instanceof Date)) return String(value).replace('T', ' ').slice(0, 19);
  const two = n => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())} ${two(value.getHours())}:${two(value.getMinutes())}:${two(value.getSeconds())}`;
}
/**
 * 接单窗口与配送时段是两回事：窗口内可以下单，配送按 delivery_start–delivery_end。
 * order_open_at 为空 = 迁移 095 之前的时段：即刻起接单，直到配送时段结束。
 */
function orderWindow(slot) {
  const open = wallClock(slot?.order_open_at);
  const end = `${String(slot?.delivery_date || '').slice(0, 10)} ${String(slot?.delivery_end || '').slice(0, 5)}:00`;
  return { open, close: open ? wallClock(slot.cutoff_at) : end };
}
/** paused 商家暂停 ｜ upcoming 还没开始接单 ｜ open 接单中 ｜ closed 已截单 */
function slotState(slot, now = campusNow()) {
  const start = String(slot?.delivery_start || '').slice(0, 5);
  const end = String(slot?.delivery_end || '').slice(0, 5);
  const { open, close } = orderWindow(slot);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(slot?.delivery_date || '').slice(0, 10)) || !HHMM.test(start) || !HHMM.test(end) || start >= end || !close || now >= close) return 'closed';
  if (!Number(slot.enabled)) return 'paused';
  return open && now < open ? 'upcoming' : 'open';
}
const isSlotOrderable = (slot, now) => slotState(slot, now) === 'open';
/** 接口返回的时段：带上算好的接单窗口和状态，前端不用自己推 */
function describeSlot(slot, now = campusNow()) {
  const { open, close } = orderWindow(slot);
  return { ...slot, order_open_at: open, order_close_at: close, order_state: slotState(slot, now) };
}
function slot(body) {
  const date = text(body.delivery_date, 10);
  const cutoff = text(body.cutoff_at, 19).replace('T', ' ');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
    || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(cutoff)
    || Number.isNaN(Date.parse(cutoff.replace(' ', 'T') + '+08:00')) || cutoff.slice(0, 10) > date
    || cutoff.slice(11, 13) > '23' || cutoff.slice(14, 16) > '59' || cutoff.slice(17) > '59'
    || new Date(cutoff.replace(' ', 'T') + '+08:00').toLocaleString('sv-SE', { timeZone: 'Asia/Singapore' }) !== cutoff) fail('日期或截止时间无效 / Invalid slot date');
  return { delivery_date: date, label_zh: text(body.label_zh, 120), label_en: text(body.label_en, 120),
    cutoff_at: cutoff, capacity: integer(body.capacity, 1, 100000), enabled: flag(body.enabled), is_demo: flag(body.is_demo ?? false) };
}
const NO_LIMIT = 100000;
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
function specialSlot(body) {
  const date = text(body.delivery_date, 10);
  const start = text(body.delivery_start, 8);
  const end = text(body.delivery_end, 8);
  if (!validDate(date) || !HHMM.test(start) || !HHMM.test(end) || start >= end) fail('日期或配送时间段无效 / Invalid date or delivery period');
  // 开始接单不填 = 现在就开始；截单不填 = 配送时段结束
  const open = body.order_open_at == null || body.order_open_at === '' ? campusNow() : wallClock(text(body.order_open_at, 19)).padEnd(19, ':00');
  if (!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(open) || !validDate(open.slice(0, 10))) fail('开始接单时间无效 / Invalid order opening time');
  const daysBefore = body.order_close_days == null || body.order_close_days === '' ? 0 : integer(Number(body.order_close_days), 0, 30);
  const closeTime = body.order_close_time == null || body.order_close_time === '' ? end : text(body.order_close_time, 8).slice(0, 5);
  if (!HHMM.test(closeTime)) fail('截单时间无效 / Invalid order cutoff time');
  const close = `${new Date(Date.parse(`${date}T00:00:00Z`) - daysBefore * 86400000).toISOString().slice(0, 10)} ${closeTime}:00`;
  if (close > `${date} ${end}:00`) fail('截单不能晚于配送结束 / Orders must close before delivery ends');
  if (open >= close) fail(`${date} 的截单时间（${close.slice(0, 16)}）必须晚于开始接单时间 / Orders must close after they open`);
  return { delivery_date: date, delivery_start: `${start}:00`, delivery_end: `${end}:00`,
    label_zh: `${text(body.label_zh, 100)} ${start}-${end}`, label_en: `${text(body.label_en, 100)} ${start}-${end}`,
    // 单量上限不填 = 不限
    order_open_at: open, cutoff_at: close, capacity: body.capacity == null || body.capacity === '' ? NO_LIMIT : integer(Number(body.capacity), 1, NO_LIMIT) };
}
function specialSlotRange(body) {
  const first = text(body.delivery_date, 10);
  const last = body.delivery_date_end == null || body.delivery_date_end === '' ? first : text(body.delivery_date_end, 10);
  if (!validDate(first) || !validDate(last)) fail('日期无效 / Invalid date');
  const dayCount = (Date.parse(last) - Date.parse(first)) / 86400000 + 1;
  if (dayCount < 1 || dayCount > 90) fail('开放日期范围最多 90 天 / Order date range must be 90 days or less');
  // 同一次开放共用一个「现在」，每天的截单按各自的配送日往前推
  const order_open_at = body.order_open_at || campusNow();
  return Array.from({ length: dayCount }, (_, index) => specialSlot({ ...body, order_open_at,
    delivery_date: new Date(Date.parse(first) + index * 86400000).toISOString().slice(0, 10) }));
}
function decode(row) {
  if (!row) return row;
  const result = { ...row };
  for (const key of ['address_json', 'items_json', 'slot_json', 'payment_json', 'coupon_json']) {
    if (typeof result[key] === 'string') result[key] = JSON.parse(result[key]);
  }
  if (result.pay_by) result.pay_by = wallClock(result.pay_by);
  return result;
}
async function transaction(work) {
  const conn = await pool.getConnection();
  try { await conn.beginTransaction(); const result = await work(conn); await conn.commit(); return result; }
  catch (err) { await conn.rollback(); throw err; }
  finally { conn.release(); }
}
async function lockUser(conn, userId) {
  const [users] = await conn.execute('SELECT id, status FROM users WHERE id = ? FOR UPDATE', [userId]);
  if (!users[0] || users[0].status === 'deactivated') fail('账号不可用 / Account unavailable', 403);
}
const wallShift = (value, minutes) => new Date(Date.parse(`${value.replace(' ', 'T')}Z`) + minutes * 60000).toISOString().slice(0, 19).replace('T', ' ');
/** 付款期限：下单后 24 小时，或截单时，取较早的；临近截单才下单的至少留 30 分钟 */
function payDeadline(close, now = campusNow()) {
  const day = wallShift(now, 24 * 60);
  const least = wallShift(now, 30);
  const due = close && close < day ? close : day;
  return due > least ? due : least;
}
/** 写进订单里，之后商家改截单时间不影响它。迁移 096 没跑时跳过：订单照常，只是不会自动取消。 */
async function setPayBy(conn, orderId, slot) {
  try { await conn.execute('UPDATE shop_orders SET pay_by=? WHERE id=?', [payDeadline(orderWindow(slot).close), orderId]); }
  catch (err) { if (err.code !== 'ER_BAD_FIELD_ERROR') throw err; }
}
async function checkout(userId, body, key, merchantId = 1, options = {}) {
  if (typeof key !== 'string' || !/^[\w-]{16,80}$/.test(key)) fail('缺少有效下单标识 / Invalid request key');
  const location = options.quote ? null : address(body.address || {});
  const slotId = integer(body.slot_id, 1);
  const expected = options.quote ? null : integer(body.expected_total_cents, 1);
  const couponCode = coupons.normalizeCode(body.coupon_code);
  // Check capability before taking a transaction connection; do not exhaust the
  // pool by asking it for a second connection while every checkout holds one.
  const couponAvailable = (couponCode || options.quote || coupons.enabled()) ? await coupons.ready() : false;
  const paymentMethod = body.payment_method || null;
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ location, slotId, expected, merchantId, paymentMethod, ...(couponCode ? {couponCode} : {}) })).digest('hex');
  return transaction(async (conn) => {
    await lockUser(conn, userId); // serializes cart writes, checkout and repeated requests for this user
    const [existing] = options.quote ? [[]] : await conn.execute('SELECT * FROM shop_orders WHERE user_id = ? AND idempotency_key = ?', [userId, key]);
    if (existing[0]) {
      if (existing[0].merchant_id !== merchantId) fail('订单不属于此商户 / Wrong merchant', 404);
      if (existing[0].request_hash !== fingerprint) fail('下单标识已用于其他内容 / Request key reused', 409);
      return { order: decode(existing[0]), replayed: true };
    }
    // 先查有没有下过这张单，再看店铺：下单成功但没收到结果时店铺刚好停业，重试仍要拿到原订单
    const [merchants] = await conn.execute('SELECT id FROM shop_merchants WHERE id=? AND enabled=1 AND deleted_at IS NULL FOR UPDATE', [merchantId]);
    if (!merchants[0]) fail('店铺已停止营业 / Store is unavailable', 409);
    if ((couponCode || options.quote) && !couponAvailable) throw Object.assign(new Error('优惠券暂未开放，请稍后重试 / Coupons are unavailable'),{status:503,publicCode:'COUPONS_UNAVAILABLE'});
    const [slots] = await conn.execute('SELECT *, CAST(delivery_date AS CHAR) AS delivery_date, CAST(cutoff_at AS CHAR) AS cutoff_at FROM shop_slots WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [slotId]);
    const selected = slots[0];
    if (!selected || selected.merchant_id !== merchantId || Number(selected.is_special) !== 1 || !isSlotOrderable(selected)) fail('这个配送时段不在下单时段内，请重新选择 / This delivery period is not taking orders', 409);
    // Current locking read: a plain COUNT under REPEATABLE READ could use the
    // snapshot established before waiting for another user's slot lock.
    const [booked] = await conn.execute("SELECT id FROM shop_orders WHERE slot_id = ? AND status <> 'cancelled' FOR UPDATE", [slotId]);
    if (booked.length >= selected.capacity) fail('时段已满 / Slot full', 409);
    const [cart] = await conn.execute('SELECT c.product_id, c.quantity FROM shop_cart_items c JOIN shop_products p ON p.id=c.product_id WHERE c.user_id = ? AND p.merchant_id = ? AND c.deleted_at IS NULL AND c.quantity > 0 ORDER BY c.product_id', [userId, merchantId]);
    if (!cart.length) fail('购物车为空 / Cart empty');
    let total = 0;
    const items = [];
    for (const line of cart) {
      const [rows] = await conn.execute('SELECT * FROM shop_products WHERE id = ? FOR UPDATE', [line.product_id]);
      const p = rows[0];
      if (!p || p.merchant_id !== merchantId || p.deleted_at || p.sold_out || p.price_cents <= 0 || p.stock < line.quantity) fail('商品库存不足或已售罄，请刷新购物车 / Stock changed', 409);
      total += p.price_cents * line.quantity;
      integer(total, 1);
      items.push({ product_id: p.id, name_zh: p.name_zh, name_en: p.name_en, spec_zh: p.spec_zh, spec_en: p.spec_en,
        price_cents: p.price_cents, quantity: line.quantity, is_demo: p.is_demo });
    }
    const [settings] = await conn.execute('SELECT payment_zh, payment_en, payment_methods FROM shop_settings WHERE id = ?', [merchantId]);
    if (!settings[0]) fail('商家尚未配置付款说明 / Payment instructions unavailable', 409);
    const parse = value => typeof value === 'string' ? JSON.parse(value) : value;
    const methods = paymentMethods(settings[0].payment_methods);
    const method = methods.find(m => m.id === paymentMethod);
    if (!options.quote && (methods.length || paymentMethod) && !method) fail('请选择付款方式 / Choose payment method');
    const payment = { ...settings[0], payment_methods: methods, delivery_zones: [], selected_method: method || null, delivery_zone: null };
    const subtotal = total;
    const coupon = couponCode ? await coupons.discount(conn,couponCode,merchantId,userId,subtotal,campusNow()) : null;
    const discount = coupon?.discount_cents || 0;
    total -= discount;
    if (options.quote) return {subtotal_cents:subtotal,discount_cents:discount,total_cents:total,coupon,server_time:campusNow()};
    if (total !== expected) throw Object.assign(new Error('价格或优惠已变更，请重新确认 / Price or discount changed'),{status:409,publicCode:'PRICE_CHANGED'});
    for (const item of items) await conn.execute('UPDATE shop_products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
    const [insert] = await conn.execute(`INSERT INTO shop_orders (user_id, slot_id, idempotency_key, request_hash, address_json, items_json, slot_json, payment_json, total_cents, merchant_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [userId, slotId, key, fingerprint, JSON.stringify(location), JSON.stringify(items),
      JSON.stringify({ delivery_date: selected.delivery_date, label_zh: selected.label_zh, label_en: selected.label_en, is_demo: selected.is_demo }), JSON.stringify(payment), total, merchantId]);
    if (couponAvailable) await conn.execute('UPDATE shop_orders SET subtotal_cents=?,discount_cents=?,coupon_json=? WHERE id=?',[subtotal,discount,coupon?JSON.stringify(coupon):null,insert.insertId]);
    if (coupon) await coupons.reserve(conn,coupon,insert.insertId,userId);
    if (method) await setPayBy(conn, insert.insertId, selected);
    await conn.execute('UPDATE shop_cart_items c JOIN shop_products p ON p.id=c.product_id SET c.deleted_at = NOW() WHERE c.user_id = ? AND p.merchant_id = ? AND c.deleted_at IS NULL', [userId, merchantId]);
    await conn.execute(`INSERT INTO shop_addresses (user_id, contact_name, contact, building, room) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE contact_name=VALUES(contact_name), contact=VALUES(contact), building=VALUES(building), room=VALUES(room)`, [userId, ...Object.values(location)]);
    const [orders] = await conn.execute('SELECT * FROM shop_orders WHERE id = ?', [insert.insertId]);
    return { order: decode(orders[0]), replayed: false };
  });
}
const MAX_DAYS = 14;
/** 同一批多日订单的下单标识：`<key>-d1`、`<key>-d2`…… */
const DAY_KEY = /-d\d{1,2}$/;

/**
 * 送水多日订购（issue 239）：一次选几天、一次付清，每天生成一张单。只限水。
 * 某天不要了由商家取消那一张（库存照常退回）。不支持优惠码。
 */
async function checkoutDays(userId, body, key, merchantId = 1) {
  if (typeof key !== 'string' || !/^[\w-]{16,72}$/.test(key)) fail('缺少有效下单标识 / Invalid request key');
  const location = address(body.address || {});
  if (!Array.isArray(body.slot_ids) || body.slot_ids.length < 1 || body.slot_ids.length > MAX_DAYS) fail(`请选择 1 到 ${MAX_DAYS} 天 / Choose 1 to ${MAX_DAYS} days`);
  const slotIds = [...new Set(body.slot_ids.map(value => integer(value, 1)))].sort((a, b) => a - b);
  if (slotIds.length !== body.slot_ids.length) fail('日期重复 / Duplicate days');
  const expected = integer(body.expected_total_cents, 1);
  const paymentMethod = body.payment_method || null;
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ location, slotIds, expected, merchantId, paymentMethod })).digest('hex');
  const couponAvailable = coupons.enabled() ? await coupons.ready() : false;
  return transaction(async (conn) => {
    await lockUser(conn, userId);
    const [existing] = await conn.execute('SELECT * FROM shop_orders WHERE user_id = ? AND idempotency_key = ?', [userId, `${key}-d1`]);
    if (existing[0]) {
      if (existing[0].merchant_id !== merchantId || existing[0].request_hash !== fingerprint) fail('下单标识已用于其他内容 / Request key reused', 409);
      return { order: decode(existing[0]), replayed: true };
    }
    const [merchants] = await conn.execute('SELECT id FROM shop_merchants WHERE id=? AND enabled=1 AND deleted_at IS NULL FOR UPDATE', [merchantId]);
    if (!merchants[0]) fail('店铺已停止营业 / Store is unavailable', 409);
    const selected = [];
    for (const slotId of slotIds) {
      const [rows] = await conn.execute('SELECT *, CAST(delivery_date AS CHAR) AS delivery_date, CAST(cutoff_at AS CHAR) AS cutoff_at FROM shop_slots WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [slotId]);
      const slot = rows[0];
      if (!slot || slot.merchant_id !== merchantId || Number(slot.is_special) !== 1 || !isSlotOrderable(slot)) fail('有日期已经不能预订，请刷新后重选 / A selected day is no longer available', 409);
      const [booked] = await conn.execute("SELECT id FROM shop_orders WHERE slot_id = ? AND status <> 'cancelled' FOR UPDATE", [slotId]);
      if (booked.length >= slot.capacity) fail('时段已满 / Slot full', 409);
      selected.push(slot);
    }
    selected.sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date)));
    if (new Set(selected.map(slot => String(slot.delivery_date))).size !== selected.length) fail('同一天只能选一个时段 / One period per day');
    const [cart] = await conn.execute('SELECT c.product_id, c.quantity FROM shop_cart_items c JOIN shop_products p ON p.id=c.product_id WHERE c.user_id = ? AND p.merchant_id = ? AND c.deleted_at IS NULL AND c.quantity > 0 ORDER BY c.product_id', [userId, merchantId]);
    if (!cart.length) fail('购物车为空 / Cart empty');
    let perDay = 0;
    const items = [];
    for (const line of cart) {
      const [rows] = await conn.execute('SELECT * FROM shop_products WHERE id = ? FOR UPDATE', [line.product_id]);
      const p = rows[0];
      if (p && p.category !== 'water') fail('多日订购只限饮用水，请先移除其他商品 / Multi-day orders are for water only', 409);
      if (!p || p.merchant_id !== merchantId || p.deleted_at || p.sold_out || p.price_cents <= 0 || p.stock < line.quantity * selected.length) fail('商品库存不足或已售罄，请刷新购物车 / Stock changed', 409);
      perDay += p.price_cents * line.quantity;
      integer(perDay, 1);
      items.push({ product_id: p.id, name_zh: p.name_zh, name_en: p.name_en, spec_zh: p.spec_zh, spec_en: p.spec_en,
        price_cents: p.price_cents, quantity: line.quantity, is_demo: p.is_demo });
    }
    if (perDay * selected.length !== expected) throw Object.assign(new Error('价格已变更，请重新确认 / Price changed'), { status: 409, publicCode: 'PRICE_CHANGED' });
    const [settings] = await conn.execute('SELECT payment_zh, payment_en, payment_methods FROM shop_settings WHERE id = ?', [merchantId]);
    if (!settings[0]) fail('商家尚未配置付款说明 / Payment instructions unavailable', 409);
    const methods = paymentMethods(settings[0].payment_methods);
    const method = methods.find(m => m.id === paymentMethod);
    if ((methods.length || paymentMethod) && !method) fail('请选择付款方式 / Choose payment method');
    const payment = { ...settings[0], payment_methods: methods, delivery_zones: [], selected_method: method || null, delivery_zone: null };
    for (const item of items) await conn.execute('UPDATE shop_products SET stock = stock - ? WHERE id = ?', [item.quantity * selected.length, item.product_id]);
    let first = null;
    for (let day = 0; day < selected.length; day++) {
      const slot = selected[day];
      const [insert] = await conn.execute(`INSERT INTO shop_orders (user_id, slot_id, idempotency_key, request_hash, address_json, items_json, slot_json, payment_json, total_cents, merchant_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [userId, slot.id, `${key}-d${day + 1}`, fingerprint, JSON.stringify(location), JSON.stringify(items),
        JSON.stringify({ delivery_date: slot.delivery_date, label_zh: slot.label_zh, label_en: slot.label_en, is_demo: slot.is_demo }), JSON.stringify(payment), perDay, merchantId]);
      if (couponAvailable) await conn.execute('UPDATE shop_orders SET subtotal_cents=?,discount_cents=?,coupon_json=? WHERE id=?', [perDay, 0, null, insert.insertId]);
      if (method) await setPayBy(conn, insert.insertId, slot);
      first ??= insert.insertId;
    }
    await conn.execute('UPDATE shop_cart_items c JOIN shop_products p ON p.id=c.product_id SET c.deleted_at = NOW() WHERE c.user_id = ? AND p.merchant_id = ? AND c.deleted_at IS NULL', [userId, merchantId]);
    await conn.execute(`INSERT INTO shop_addresses (user_id, contact_name, contact, building, room) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE contact_name=VALUES(contact_name), contact=VALUES(contact), building=VALUES(building), room=VALUES(room)`, [userId, ...Object.values(location)]);
    const [orders] = await conn.execute('SELECT * FROM shop_orders WHERE id = ?', [first]);
    return { order: decode(orders[0]), replayed: false };
  });
}

const batchPrefix = key => (DAY_KEY.test(key || '') ? `${key.replace(DAY_KEY, '').replace(/_/g, '\\_')}-d%` : null);

/** 付款截图、收货信息要写到哪几张单：单日单只有自己，多日单是同一批里还没核实的全部 */
async function pendingTargets(conn, order, userId, merchantId) {
  const batch = batchPrefix(order.idempotency_key);
  if (!batch) return [order.id];
  const [rows] = await conn.execute("SELECT id FROM shop_orders WHERE user_id=? AND merchant_id=? AND status='pending_verification' AND idempotency_key LIKE ? FOR UPDATE", [userId, merchantId, batch]);
  return rows.map(row => row.id);
}

/** 某个范围里未完成的订单数。先锁住店铺或时段行再调用：下单也锁它们，数完不会再冒出新单。 */
async function activeOrders(conn, column, ids) {
  const [rows] = await conn.execute(`SELECT COUNT(*) AS n FROM shop_orders WHERE ${column} IN (${ids.map(() => '?').join(',')}) AND ${ACTIVE_SQL}`, ids);
  return Number(rows[0]?.n) || 0;
}
/** 下架店铺。还有未完成订单时不让删，否则那些订单谁都处理不了。 */
async function deleteStore(merchantId) {
  await transaction(async conn => {
    const [stores] = await conn.execute('SELECT id FROM shop_merchants WHERE id=? AND deleted_at IS NULL FOR UPDATE', [merchantId]);
    if (!stores[0]) fail('店铺不存在或已删除 / Store not found or already deleted', 404);
    const active = await activeOrders(conn, 'merchant_id', [merchantId]);
    if (active) fail(`还有 ${active} 张未完成的订单，请先完成或取消再删除店铺 / Finish or cancel ${active} active orders before deleting this store`, 409);
    const [refunds] = await conn.execute("SELECT COUNT(*) AS n FROM shop_orders WHERE merchant_id=? AND refund_status='due'", [merchantId]);
    if (Number(refunds[0]?.n)) fail(`还有 ${refunds[0].n} 张订单待退款，请先退款再删除店铺 / Refund ${refunds[0].n} cancelled orders before deleting this store`, 409);
    await conn.execute('UPDATE shop_merchants SET enabled=0,deleted_at=NOW() WHERE id=? AND deleted_at IS NULL', [merchantId]);
  });
}

const hasProof = async (conn, orderId) => (await conn.execute('SELECT order_id FROM shop_payment_proofs WHERE order_id=?', [orderId]))[0].length > 0;

/** 取消一张已锁住的订单：退库存、退优惠券，记下谁取消、为什么、要不要退款 */
async function cancelOrder(conn, order, { by, reason = null, refund = null }) {
  for (const item of [...order.items_json].sort((a, b) => a.product_id - b.product_id)) {
    await conn.execute('UPDATE shop_products SET stock = stock + ? WHERE id = ?', [item.quantity, item.product_id]);
  }
  await coupons.transition(conn, order, 'cancelled');
  await conn.execute("UPDATE shop_orders SET status='cancelled',cancelled_by=?,cancel_reason=?,refund_status=? WHERE id=?", [by, reason, refund, order.id]);
  return { ...order, status: 'cancelled', cancelled_by: by, cancel_reason: reason, refund_status: refund };
}

/** 学生自己的、还没核实的订单；没有就报错 */
async function lockOwnPending(conn, userId, orderId, merchantId) {
  const [rows] = await conn.execute('SELECT * FROM shop_orders WHERE id=? AND user_id=? AND merchant_id=? FOR UPDATE', [orderId, userId, merchantId]);
  if (!rows[0]) fail('订单不存在 / Order not found', 404);
  if (rows[0].status !== 'pending_verification') fail('商家已处理这张订单，请联系商家 / The store has already processed this order. Please contact the store', 409);
  return decode(rows[0]);
}

/** 学生取消：只限还没上传付款截图的单，付了款的要找商家退 */
const cancelOwnOrder = (userId, orderId, merchantId) => transaction(async conn => {
  const order = await lockOwnPending(conn, userId, orderId, merchantId);
  if (await hasProof(conn, orderId)) fail('已上传付款截图，请联系商家取消 / A receipt is uploaded. Please contact the store to cancel', 409);
  return cancelOrder(conn, order, { by: 'student' });
});

/** 商家核实收款之前，学生可以改收货信息。一次订多天的一起改，免得送到两个地方 */
const changeAddress = (userId, orderId, merchantId, body) => transaction(async conn => {
  const location = address(body || {});
  const order = await lockOwnPending(conn, userId, orderId, merchantId);
  for (const target of await pendingTargets(conn, order, userId, merchantId)) await conn.execute('UPDATE shop_orders SET address_json=? WHERE id=?', [JSON.stringify(location), target]);
  return { ...order, address_json: location };
});

/** 同一批多日单里还没核实的有几张、一共多少钱：学生一次付清，要看总数 */
async function pendingBatch(query, order) {
  const batch = batchPrefix(order.idempotency_key);
  if (!batch || order.status !== 'pending_verification') return null;
  const rows = await query("SELECT COUNT(*) AS n, SUM(total_cents) AS total FROM shop_orders WHERE user_id=? AND merchant_id=? AND status='pending_verification' AND idempotency_key LIKE ?", [order.user_id, order.merchant_id, batch]);
  return Number(rows[0]?.n) > 1 ? { count: Number(rows[0].n), total_cents: Number(rows[0].total) } : null;
}

/**
 * 一次订多天的单共用一张付款截图：告诉商家这张截图一共付了几天、多少钱，免得拿一天的金额去核对。
 * 返回 Map(订单号 → { count, total_cents })。
 */
async function paidBatches(query, orders, merchantId) {
  const groupOf = order => (order.has_proof && DAY_KEY.test(order.idempotency_key || '') ? `${order.user_id}/${order.idempotency_key.replace(DAY_KEY, '')}` : null);
  const users = [...new Set(orders.filter(groupOf).map(order => order.user_id))];
  if (!users.length) return new Map();
  const rows = await query(`SELECT o.id,o.user_id,o.idempotency_key,o.total_cents,1 AS has_proof FROM shop_orders o JOIN shop_payment_proofs p ON p.order_id=o.id
    WHERE o.merchant_id=? AND o.user_id IN (${users.map(() => '?').join(',')}) AND o.idempotency_key LIKE '%-d%'`, [merchantId, ...users]);
  const totals = new Map();
  for (const row of rows) {
    const group = groupOf(row);
    if (!group) continue;
    const sum = totals.get(group) || { count: 0, total_cents: 0 };
    totals.set(group, { count: sum.count + 1, total_cents: sum.total_cents + row.total_cents });
  }
  return new Map(orders.filter(order => totals.get(groupOf(order))?.count > 1).map(order => [order.id, totals.get(groupOf(order))]));
}

/** 超过付款期限还没上传截图的单：逐张锁住再查一次才取消。返回真正取消掉的。 */
async function expireUnpaid(query, now = campusNow()) {
  const due = await query("SELECT o.id FROM shop_orders o WHERE o.status='pending_verification' AND o.pay_by<=? AND NOT EXISTS (SELECT 1 FROM shop_payment_proofs p WHERE p.order_id=o.id) ORDER BY o.id LIMIT 200", [now]);
  const cancelled = [];
  for (const { id: orderId } of due) {
    try {
      const order = await transaction(async conn => {
        const [rows] = await conn.execute('SELECT * FROM shop_orders WHERE id=? FOR UPDATE', [orderId]);
        const row = decode(rows[0]);
        if (row?.status !== 'pending_verification' || !row.pay_by || row.pay_by > now || await hasProof(conn, orderId)) return null;
        return cancelOrder(conn, row, { by: 'system' });
      });
      if (order) cancelled.push(order);
    } catch (err) { console.warn('[shop-expire]', orderId, err.code || err.message); }
  }
  return cancelled;
}

/** 商家点错了：退回上一步。from 是商家看到的状态，对不上就不动 */
const stepBack = (id, from, merchantId) => transaction(async conn => {
  const [rows] = await conn.execute('SELECT * FROM shop_orders WHERE id=? AND merchant_id=? AND deleted_at IS NULL FOR UPDATE', [id, merchantId]);
  if (!rows[0]) fail('订单不存在 / Order not found', 404);
  if (rows[0].status !== from || !Object.hasOwn(STEP_BACK, from)) fail('订单状态已变，请刷新 / The order has changed. Refresh and try again', 409);
  await conn.execute('UPDATE shop_orders SET status=? WHERE id=?', [STEP_BACK[from], id]);
  return { ...decode(rows[0]), status: STEP_BACK[from] };
});

/** 商家把钱退了 */
const markRefunded = (id, merchantId) => transaction(async conn => {
  const [rows] = await conn.execute('SELECT * FROM shop_orders WHERE id=? AND merchant_id=? FOR UPDATE', [id, merchantId]);
  if (!rows[0]) fail('订单不存在 / Order not found', 404);
  if (rows[0].refund_status !== 'due') fail('这张订单没有待退款 / No refund is due on this order', 409);
  await conn.execute("UPDATE shop_orders SET refund_status='done' WHERE id=?", [id]);
  return { ...decode(rows[0]), refund_status: 'done' };
});

/** cancel 只在取消时用：{ reason, paid }。已核实收款的单取消后一定要退款；还没核实的由商家说收没收到。 */
async function changeStatus(id, next, merchantId = 1, cancel = {}) {
  if (!Object.hasOwn(TRANSITIONS, next)) fail('订单状态无效 / Invalid status');
  return transaction(async conn => {
    const [rows] = await conn.execute('SELECT * FROM shop_orders WHERE id = ? FOR UPDATE', [id]);
    const order = decode(rows[0]);
    if (!order || order.merchant_id !== merchantId) fail('订单不存在 / Order not found', 404);
    if (order.status === next) return { ...order, replayed: true };
    if(next==='confirmed' && order.payment_json?.selected_method){
      const [proofs]=await conn.execute('SELECT order_id FROM shop_payment_proofs WHERE order_id=?',[id]);
      if(!proofs.length) fail('请先核实付款截图 / Payment receipt required',409);
    }
    if (!TRANSITIONS[order.status]?.includes(next)) fail('不允许的状态变更 / Invalid transition', 409);
    if (next === 'cancelled') {
      const reason = optionalText(cancel.reason, 200);
      if (!reason) fail('请填写取消原因，学生会看到 / Enter a reason. The customer will see it');
      const paid = order.status === 'pending_verification' ? cancel.paid !== false && await hasProof(conn, id) : !!order.payment_json?.selected_method;
      return cancelOrder(conn, order, { by: 'merchant', reason, refund: paid ? 'due' : null });
    }
    await coupons.transition(conn,order,next);
    await conn.execute('UPDATE shop_orders SET status = ? WHERE id = ?', [next, id]);
    return { ...order, status: next };
  });
}
module.exports = { CATEGORIES, TRANSITIONS, STEP_BACK, ACTIVE_SQL, activeOrders, optionalText, payDeadline, cancelOwnOrder, changeAddress, pendingBatch, expireUnpaid, stepBack, markRefunded, deleteStore, fail, integer, text, address, product, paymentMethods, slot, specialSlot, specialSlotRange, decode, transaction, lockUser, checkout, checkoutDays, pendingTargets, paidBatches, changeStatus, campusNow, slotState, describeSlot };
