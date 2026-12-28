import { useState } from 'react';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { statuses } from './shopLabels';

const VIEWS = { unpaid: ['待付款', 'Awaiting payment'], to_verify: ['待核实收款', 'Payment to verify'], refund_due: ['待退款', 'Refund due'] };

/** 按配送日期、楼栋、状态筛选订单和备货清单 */
export default function ShopOrderFilters({ value, onChange, isZh }) {
  const t = (zh, en) => isZh ? zh : en;
  const [building, setBuilding] = useState(value.building || '');
  const set = changes => onChange(Object.fromEntries(Object.entries({ ...value, ...changes }).filter(([, v]) => v)));
  return <form className="shop-order" aria-label={t('筛选订单', 'Filter orders')} onSubmit={event => { event.preventDefault(); set({ building: building.trim() }); }}>
    <div className="shop-form-grid">
      <Input id="filter-date" type="date" label={t('配送日期', 'Delivery date')} value={value.date || ''} onChange={event => set({ date: event.target.value })} />
      <label className="shop-field" htmlFor="filter-status">{t('状态', 'Status')}<select id="filter-status" value={value.view || value.status || ''} onChange={event => set(VIEWS[event.target.value] ? { view: event.target.value, status: '' } : { status: event.target.value, view: '' })}>
        <option value="">{t('全部', 'All')}</option>
        {[...Object.entries(VIEWS), ...Object.entries(statuses).filter(([key]) => key !== 'pending_verification')].map(([key, names]) => <option key={key} value={key}>{names[isZh ? 0 : 1]}</option>)}
      </select></label>
      <Input id="filter-building" label={t('宿舍楼', 'Building')} maxLength={40} value={building} onChange={event => setBuilding(event.target.value)} />
    </div>
    <div className="shop-actions"><Button type="submit" variant="outline">{t('按楼栋筛选', 'Filter by building')}</Button>
      {!!Object.keys(value).length && <Button type="button" variant="ghost" onClick={() => { setBuilding(''); onChange({}); }}>{t('清除筛选', 'Clear filters')}</Button>}</div>
  </form>;
}
