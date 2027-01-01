import { useState } from 'react';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import ReceiptViewer from './ShopReceipt';
import ShopOrderAmounts from './ShopOrderAmounts';
import ShopOrderNotes from './ShopOrderNotes';
import { isUnpaid, localized, money, nameWithSpec, orderStatus, orderTime, statuses, stepBack, transitions } from './shopLabels';

/** 商家后台的一张订单。act(run) 执行一个操作并刷新列表。 */
export default function ShopOrderCard({ order, api, isZh, locked, checkbox, act, onDelete }) {
  const t = (zh, en) => isZh ? zh : en;
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [paid, setPaid] = useState(true);
  const waiting = order.status === 'pending_verification';
  const method = order.payment_json?.selected_method;
  const label = value => statuses[value][isZh ? 0 : 1];
  const advance = value => {
    // 确认收款后不能退回，先问一次
    const batch = order.paid_batch;
    if (value === 'confirmed' && !window.confirm(t(`确认已收到 ${money(order.total_cents)}？${batch ? `（截图是 ${batch.count} 天一起付的，共 ${money(batch.total_cents)}）` : ''}确认后不能退回。`, `Confirm that you received ${money(order.total_cents)}? ${batch ? `(One receipt covers ${batch.count} days, ${money(batch.total_cents)} in total.) ` : ''}This cannot be undone.`))) return;
    act(() => api.status(order.id, value));
  };
  return <article className="shop-order">
    <div className="shop-order-top">{checkbox}<strong>{money(order.total_cents)}</strong><span className="shop-status">{orderStatus(order, isZh)}</span></div>
    <p>{order.slot_json.delivery_date} · {localized(order.slot_json, 'label', isZh)}</p>
    <p>{order.address_json.building} / {order.address_json.room} · {order.address_json.contact_name} · {order.address_json.contact}</p>
    <p>{t('下单时间', 'Ordered')}：{orderTime(order.created_at, isZh)}{method && <> · {t('付款方式', 'Payment')}：{localized(method, 'name', isZh)}</>}</p>
    {order.items_json.map(item => <p key={item.product_id}>{nameWithSpec(item, isZh)} × {item.quantity}</p>)}
    <ShopOrderAmounts order={order} isZh={isZh} />
    <ShopOrderNotes order={order} isZh={isZh} />
    {waiting && order.paid_batch && <p className="shop-warning">{t(`这位顾客一次订了 ${order.paid_batch.count} 天，截图是一起付的，共 ${money(order.paid_batch.total_cents)}。`, `This customer ordered ${order.paid_batch.count} days and paid ${money(order.paid_batch.total_cents)} with one receipt.`)}</p>}
    <ReceiptViewer api={api} order={order} isZh={isZh} />
    <div className="shop-actions">
      {transitions[order.status]?.map(value => value === 'cancelled'
        ? <Button key={value} variant="outline" disabled={locked} onClick={() => { setReason(''); setPaid(true); setCancelling(true); }}>{t('取消订单', 'Cancel order')}</Button>
        : <Button key={value} variant="outline" disabled={locked || (isUnpaid(order) && !!method)} onClick={() => advance(value)}>{value === 'confirmed' ? t('确认收款', 'Verify payment') : label(value)}</Button>)}
      {stepBack[order.status] && <Button variant="ghost" disabled={locked} onClick={() => { if (window.confirm(t(`把订单 #${order.id} 退回「${label(stepBack[order.status])}」？`, `Move order #${order.id} back to “${label(stepBack[order.status])}”?`))) act(() => api.stepBack(order.id, order.status)); }}>{t('退回上一步', 'Step back')}</Button>}
      {order.refund_status === 'due' && <Button variant="outline" disabled={locked} onClick={() => { if (window.confirm(t(`已经把 ${money(order.total_cents)} 退给学生了？`, `Have you refunded ${money(order.total_cents)} to the customer?`))) act(() => api.markRefunded(order.id)); }}>{t('标为已退款', 'Mark as refunded')}</Button>}
      {order.status === 'cancelled' && order.refund_status !== 'due' && <Button variant="danger" disabled={locked} onClick={() => { if (window.confirm(t(`删除已取消的订单 #${order.id}？记录会保留在系统历史中。`, `Remove cancelled order #${order.id} from this list? Its history will be preserved.`))) onDelete(); }}>{t('删除订单', 'Delete order')}</Button>}
    </div>
    <Modal open={cancelling} onClose={() => setCancelling(false)} title={t(`取消订单 #${order.id}`, `Cancel order #${order.id}`)}>
      <form className="shop-editor" onSubmit={event => { event.preventDefault(); setCancelling(false); act(() => api.status(order.id, 'cancelled', { reason: reason.trim(), paid })); }}>
        <Input id={`cancel-reason-${order.id}`} label={t('取消原因（学生会看到）', 'Reason (shown to the customer)')} required maxLength={200} value={reason} onChange={event => setReason(event.target.value)} />
        {waiting && !!order.has_proof && <label className="shop-order-select"><input type="checkbox" checked={paid} onChange={event => setPaid(event.target.checked)} /><span>{t('已经收到这笔钱，需要退款', 'I received this payment and need to refund it')}</span></label>}
        <p>{t('库存会退回。', 'Stock will be restored.')}{!waiting && t('这张订单已确认收款，取消后会标为「待退款」。', ' This order is paid, so it will be marked “Refund due”.')}</p>
        <div className="shop-actions"><Button type="submit" variant="danger" disabled={!reason.trim()}>{t('确认取消', 'Cancel order')}</Button><Button type="button" variant="outline" onClick={() => setCancelling(false)}>{t('返回', 'Go back')}</Button></div>
      </form>
    </Modal>
  </article>;
}
