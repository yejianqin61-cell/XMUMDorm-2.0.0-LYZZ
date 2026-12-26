import Input from '../../components/ui/Input';

/** 配送时间与接单时间分两组填：什么时候送，和什么时候能下单，互不影响。 */
export default function ShopSlotFields({ draft, setDraft, isZh }) {
  const t = (zh, en) => isZh ? zh : en;
  const field = (key, zh, en, type, extra = {}) => <Input id={`edit-${key}`} label={t(zh, en)} type={type} required value={draft[key] ?? ''}
    onChange={e => setDraft({ ...draft, [key]: e.target.value })} {...extra} />;
  return <>
    <fieldset className="shop-order"><h3>{t('什么时候配送', 'Delivery')}</h3>
      <div className="shop-form-grid">
        {field('delivery_date', draft.id ? '配送日期' : '配送日期（从）', draft.id ? 'Delivery date' : 'Delivery dates (from)', 'date')}
        {!draft.id && field('delivery_date_end', '配送日期（至）', 'Delivery dates (through)', 'date', { min: draft.delivery_date })}
        {field('delivery_start', '配送开始', 'Delivery starts', 'time')}
        {field('delivery_end', '配送结束', 'Delivery ends', 'time')}
      </div>
    </fieldset>
    <fieldset className="shop-order"><h3>{t('什么时候接单', 'Taking orders')}</h3>
      <div className="shop-form-grid">
        {field('order_open_at', '开始接单（不填就是现在）', 'Orders open (blank = now)', 'datetime-local', { required: false })}
        <label className="shop-field" htmlFor="edit-order_close_days">{t('截单日', 'Cutoff day')}
          <select id="edit-order_close_days" value={draft.order_close_days} onChange={e => setDraft({ ...draft, order_close_days: Number(e.target.value) })}>
            {[...new Set([0, 1, 2, 3, 7, draft.order_close_days])].sort((a, b) => a - b).map(days => <option key={days} value={days}>{days === 0 ? t('配送当天', 'Delivery day') : t(`配送前 ${days} 天`, `${days} day(s) before`)}</option>)}
          </select></label>
        {field('order_close_time', '截单时间', 'Cutoff time', 'time')}
      </div>
    </fieldset>
  </>;
}
