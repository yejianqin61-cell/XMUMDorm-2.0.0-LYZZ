import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';

/** 店名、公告、联系方式：顾客在店铺页和订单页看到 */
export default function ShopStoreInfo({ api, store, isZh, onSaved }) {
  const t = (zh, en) => isZh ? zh : en;
  const [draft, setDraft] = useState({ name_zh: store.name_zh, name_en: store.name_en, contact: store.contact, notice_zh: store.notice_zh, notice_en: store.notice_en });
  const save = useMutation({ mutationFn: () => api.saveStore(draft), onSuccess: onSaved });
  const set = key => event => setDraft({ ...draft, [key]: event.target.value });
  return <form className="shop-editor" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    <h2>{t('店铺信息', 'Store info')}</h2>
    <Input id="store-name_zh" label={t('店铺中文名', 'Chinese store name')} required maxLength={120} value={draft.name_zh} onChange={set('name_zh')} />
    <Input id="store-name_en" label={t('店铺英文名', 'English store name')} required maxLength={120} value={draft.name_en} onChange={set('name_en')} />
    <Input id="store-contact" label={t('联系方式（顾客可见，如微信号或 WhatsApp）', 'Contact shown to customers (e.g. WhatsApp)')} maxLength={200} value={draft.contact} onChange={set('contact')} />
    {[['notice_zh', '店铺公告（选填）', 'Notice in Chinese (optional)'], ['notice_en', '英文公告（选填）', 'Notice in English (optional)']].map(([key, zh, en]) => <label className="shop-field" key={key} htmlFor={`store-${key}`}>{t(zh, en)}<textarea id={`store-${key}`} rows={3} maxLength={500} value={draft[key]} onChange={set(key)} /></label>)}
    {save.error && <p role="alert">{save.error.message}</p>}
    <Button type="submit" loading={save.isPending}>{t('保存', 'Save')}</Button>
  </form>;
}
