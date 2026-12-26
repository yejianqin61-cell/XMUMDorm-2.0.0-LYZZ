import Button from '../../components/ui/Button';
import { localized } from './shopLabels';
import { SLOT_STATES, shortTime } from './shopSlots';

export default function ShopSlotList({ slots = [], isZh, busy, onAdd, onEdit, onAccepting }) {
  const t = (zh, en) => isZh ? zh : en;
  const active = slots.filter(slot => slot.order_state !== 'closed').reverse();
  const closed = slots.filter(slot => slot.order_state === 'closed');
  const row = slot => <article className="shop-order" key={slot.id}>
    <div className="shop-order-top"><strong>{slot.delivery_date} · {localized(slot, 'label', isZh)}</strong><span className="shop-status">{SLOT_STATES[slot.order_state]?.[isZh ? 0 : 1]}</span></div>
    <p>{t('接单', 'Orders')}：{slot.order_open_at ? shortTime(slot.order_open_at) : t('现在', 'now')} → {shortTime(slot.order_close_at)} {t('截单', 'cutoff')}</p>
    <div className="shop-actions">
      {slot.order_state !== 'closed' && <Button variant="outline" disabled={busy} onClick={() => onAccepting(slot.id, slot.order_state === 'paused')}>{slot.order_state === 'paused' ? t('恢复接单', 'Resume') : t('暂停接单', 'Pause')}</Button>}
      <Button variant="outline" onClick={() => onEdit(slot)}>{t('编辑', 'Edit')}</Button>
    </div>
  </article>;
  return <>
    <h2>{t('配送与接单时间', 'Delivery & order times')}</h2>
    <p>{t('顾客在「开始接单」到「截单」之间可以下单，并选择配送时间。', 'Customers can order, and choose a delivery time, from when orders open until the cutoff.')}</p>
    <div className="shop-actions">
      <Button onClick={onAdd}>{t('开放配送日期', 'Open delivery dates')}</Button>
      {active.some(slot => slot.order_state !== 'paused') && <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm(t('暂停全部时段的接单？已下的订单不受影响。', 'Pause all delivery times? Existing orders are not affected.'))) onAccepting('all', false); }}>{t('全部暂停', 'Pause all')}</Button>}
      {active.some(slot => slot.order_state === 'paused') && <Button variant="outline" disabled={busy} onClick={() => onAccepting('all', true)}>{t('全部恢复', 'Resume all')}</Button>}
    </div>
    {!active.length && <p role="status">{t('现在没有可接单的时段，顾客暂时不能下单。', 'No delivery times are open, so customers cannot order.')}</p>}
    {active.map(row)}
    {!!closed.length && <details><summary>{t(`已截单（${closed.length}）`, `Closed (${closed.length})`)}</summary>{closed.map(row)}</details>}
  </>;
}
