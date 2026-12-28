import { localized, money } from './shopLabels';
import { shortTime } from './shopSlots';

const MAX_DAYS = 14;

/** 订水选日期：可多选，每天一张单；同一天只能选一个时段 */
export default function ShopDayPicker({ slots, picked, perDay, disabled, isZh, onChange }) {
  const t = (zh, en) => isZh ? zh : en;
  const toggle = (slot, on) => onChange(on
    ? [...picked.filter(item => item.delivery_date !== slot.delivery_date), slot].map(item => item.id)
    : picked.filter(item => item.id !== slot.id).map(item => item.id));
  return <fieldset className="shop-order"><legend>{t('配送日期（可选多天）', 'Delivery days (choose one or more)')}</legend>
    {slots.map(slot => { const on = picked.some(item => item.id === slot.id); return <p key={slot.id}><label className="shop-order-select">
      <input type="checkbox" checked={on} disabled={disabled || (!on && picked.length >= MAX_DAYS)} onChange={event => toggle(slot, event.target.checked)} />
      <span>{slot.delivery_date} · {localized(slot, 'label', isZh)} · {t(`${shortTime(slot.order_close_at)} 截单`, `order by ${shortTime(slot.order_close_at)}`)}</span></label></p>; })}
    {picked.length > 1 && <p role="status">{t(`共 ${picked.length} 天，每天 ${money(perDay)}。购物车里的数量每天各送一份，不能用优惠码。`, `${picked.length} days at ${money(perDay)} each. The full cart is delivered every day. Coupons do not apply.`)}</p>}
  </fieldset>;
}
