import { isUnpaid } from './shopLabels';
import { shortTime } from './shopSlots';

/** 付款期限、取消原因和退款情况。学生和商家看到的是同一份。 */
export default function ShopOrderNotes({ order, isZh }) {
  const t = (zh, en) => isZh ? zh : en;
  const cancelled = order.status === 'cancelled' && {
    student: t('学生已取消', 'Cancelled by the customer'),
    system: t('超过付款期限，已自动取消。如果已经付款，请联系商家。', 'Cancelled automatically at the payment deadline. If you already paid, contact the store.'),
    merchant: t(`商家取消：${order.cancel_reason || ''}`, `Cancelled by the store: ${order.cancel_reason || ''}`),
  }[order.cancelled_by];
  return <>
    {isUnpaid(order) && order.pay_by && <p className="shop-warning">{t(`请在 ${shortTime(order.pay_by)} 前付款并上传截图，过时自动取消。`, `Pay and upload a receipt by ${shortTime(order.pay_by)}, or the order is cancelled.`)}</p>}
    {cancelled && <p>{cancelled}</p>}
    {order.refund_status && <p className="shop-warning">{order.refund_status === 'due' ? t('待退款', 'Refund due') : t('已退款', 'Refunded')}</p>}
  </>;
}
