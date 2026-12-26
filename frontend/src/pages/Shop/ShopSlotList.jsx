import { useState } from 'react';
import Button from '../../components/ui/Button';
import { localized } from './shopLabels';
import { NO_LIMIT, SLOT_STATES, activeOrderTotal, shortTime } from './shopSlots';

export default function ShopSlotList({ slots = [], isZh, busy, onAdd, onEdit, onAccepting, onDelete }) {
  const t = (zh, en) => isZh ? zh : en;
  const [chosen, setChosen] = useState([]);
  const active = slots.filter(slot => slot.order_state !== 'closed').reverse();
  const closed = slots.filter(slot => slot.order_state === 'closed');
  // 删掉或刷新后不在列表里的不再算选中
  const selected = slots.filter(slot => chosen.includes(slot.id));
  const remove = list => {
    const orders = activeOrderTotal(list);
    const title = list.length === 1
      ? t(`删除 ${list[0].delivery_date} ${localized(list[0], 'label', true)}？`, `Delete ${list[0].delivery_date} ${localized(list[0], 'label', false)}?`)
      : t(`删除选中的 ${list.length} 个配送时间？`, `Delete ${list.length} delivery times?`);
    const note = orders
      ? t(`还有 ${orders} 张未完成的订单，不会取消，仍需按原时间配送。`, `${orders} active orders stay in place and still need to be delivered as scheduled.`)
      : t('删除后顾客不能再选。', 'Customers can no longer choose them.');
    if (window.confirm(`${title}\n${note}`)) onDelete(list.map(slot => slot.id));
  };
  const row = slot => <article className="shop-order" key={slot.id}>
    <div className="shop-order-top">
      <label className="shop-order-select"><input type="checkbox" disabled={busy} checked={chosen.includes(slot.id)}
        onChange={event => setChosen(event.target.checked ? [...chosen, slot.id] : chosen.filter(value => value !== slot.id))} />
        <strong>{slot.delivery_date} · {localized(slot, 'label', isZh)}</strong></label>
      <span className="shop-status">{SLOT_STATES[slot.order_state]?.[isZh ? 0 : 1]}</span></div>
    <p>{t('接单', 'Orders')}：{slot.order_open_at ? shortTime(slot.order_open_at) : t('现在', 'now')} → {shortTime(slot.order_close_at)} {t('截单', 'cutoff')}</p>
    <p>{slot.order_count ? t(`${slot.order_count} 张订单，${slot.active_orders} 张未完成`, `${slot.order_count} orders, ${slot.active_orders} active`) : t('还没有订单', 'No orders yet')}{slot.capacity < NO_LIMIT && (slot.order_count >= slot.capacity ? t(` · 已满（最多 ${slot.capacity} 单）`, ` · Full (limit ${slot.capacity})`) : t(` · 最多 ${slot.capacity} 单`, ` · limit ${slot.capacity}`))}</p>
    <div className="shop-actions">
      {slot.order_state !== 'closed' && <Button variant="outline" disabled={busy} onClick={() => onAccepting(slot.id, slot.order_state === 'paused')}>{slot.order_state === 'paused' ? t('恢复接单', 'Resume') : t('暂停接单', 'Pause')}</Button>}
      {!slot.past && <Button variant="outline" onClick={() => onEdit(slot)}>{t('编辑', 'Edit')}</Button>}
      <Button variant="danger" disabled={busy} onClick={() => remove([slot])}>{t('删除', 'Delete')}</Button>
    </div>
  </article>;
  return <>
    <h2>{t('配送与接单时间', 'Delivery & order times')}</h2>
    <p>{t('顾客在「开始接单」到「截单」之间可以下单，并选择配送时间。', 'Customers can order, and choose a delivery time, from when orders open until the cutoff.')}</p>
    <div className="shop-actions">
      <Button onClick={onAdd}>{t('开放配送日期', 'Open delivery dates')}</Button>
      {active.some(slot => slot.order_state !== 'paused') && <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm(t('暂停全部时段的接单？已下的订单不受影响。', 'Pause all delivery times? Existing orders are not affected.'))) onAccepting('all', false); }}>{t('全部暂停', 'Pause all')}</Button>}
      {active.some(slot => slot.order_state === 'paused') && <Button variant="outline" disabled={busy} onClick={() => onAccepting('all', true)}>{t('全部恢复', 'Resume all')}</Button>}
      {!!selected.length && <Button variant="danger" disabled={busy} onClick={() => remove(selected)}>{t(`删除所选（${selected.length}）`, `Delete selected (${selected.length})`)}</Button>}
    </div>
    {!active.length && <p role="status">{t('现在没有可接单的时段，顾客暂时不能下单。', 'No delivery times are open, so customers cannot order.')}</p>}
    {active.map(row)}
    {!!closed.length && <details><summary>{t(`已截单（${closed.length}）`, `Closed (${closed.length})`)}</summary>
      <div className="shop-actions"><Button variant="outline" disabled={busy} onClick={() => remove(closed)}>{t('清理已截单', 'Clear closed')}</Button></div>
      {closed.map(row)}</details>}
  </>;
}
