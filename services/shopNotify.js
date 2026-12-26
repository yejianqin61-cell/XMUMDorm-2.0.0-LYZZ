/** 商城站内通知。发不出去不影响订单，所有函数都不抛错（createNotification 自己吞错并记日志）。 */
const { query } = require('../database');
const { createNotification, createNotificationBatch } = require('./notificationService');

// 学生要知道的几步；「备货中」不单独提醒
const STATUS_EVENTS = ['confirmed', 'delivering', 'completed', 'cancelled'];

const merchantOf = async order => (await query('SELECT id,slug,name_zh,name_en FROM shop_merchants WHERE id=?', [order.merchant_id]))[0];

/** 告诉学生订单有变化。event：confirmed / delivering / completed / cancelled / expired / refunded */
async function orderChanged(order, event, merchant) {
  try {
    const store = merchant || await merchantOf(order);
    if (!store) return;
    await createNotification({ userId: order.user_id, type: 'shop_order_update', extra: {
      targetType: 'shop_order', targetId: order.id, targetTitle: `${store.name_zh} #${order.id}`,
      targetPath: `/shop/store/${store.slug}/orders/${order.id}`, event,
      ...(order.cancel_reason ? { reason: order.cancel_reason } : {}), ...(order.refund_status ? { refund: order.refund_status } : {}),
    } });
  } catch (err) { console.warn('[shop-notify]', err.code || err.message); }
}

/** 告诉商家：有付款截图等着核实 */
async function receiptUploaded(merchant, orderId, count = 1) {
  try {
    const members = await query('SELECT user_id FROM shop_merchant_members WHERE merchant_id=?', [merchant.id]);
    await createNotificationBatch(members.map(member => member.user_id), { type: 'shop_order_new', extra: {
      targetType: 'shop_store', targetId: merchant.id, targetTitle: merchant.name_zh,
      targetPath: `/shop/store/${merchant.slug}/manage`, orderId, count,
    } });
  } catch (err) { console.warn('[shop-notify]', err.code || err.message); }
}

/** 定时任务：取消超时未付款的单并通知学生。迁移 096 没跑时什么都不做。 */
async function runUnpaidExpiry() {
  try {
    for (const order of await require('./shop').expireUnpaid(query)) await orderChanged(order, 'expired');
  } catch (err) {
    if (!['ER_BAD_FIELD_ERROR', 'ER_NO_SUCH_TABLE'].includes(err.code)) console.warn('[shop-expire]', err.code || err.message);
  }
}

module.exports = { STATUS_EVENTS, orderChanged, receiptUploaded, runUnpaidExpiry };
