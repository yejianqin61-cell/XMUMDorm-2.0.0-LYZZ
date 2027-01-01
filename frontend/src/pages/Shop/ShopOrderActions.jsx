import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { isUnpaid } from './shopLabels';

const FIELDS = [['contact_name', '联系人', 'Name', 100], ['contact', '联系方式', 'Contact', 120], ['building', '宿舍楼', 'Dorm building', 40], ['room', '房间号', 'Room', 30]];

/** 学生在商家核实收款之前能做的：改收货信息；还没上传截图时可以取消 */
export default function ShopOrderActions({ api, order, isZh, onChanged }) {
  const t = (zh, en) => isZh ? zh : en;
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState('');
  const act = useMutation({
    mutationFn: ({ run }) => run(),
    onSuccess: (_data, { done }) => { setDraft(null); setMessage(done); onChanged(); },
    onError: error => { setMessage(error.message); onChanged(); },
  });
  // 一次订了几天：取消只取消这一天，收货信息是一起改
  const days = order.batch?.count;
  const cancel = () => {
    if (window.confirm(t(`取消这张订单？${days ? '只取消这一天，其他天照常。' : ''}已经付款的话请不要取消，先上传截图。`, `Cancel this order? ${days ? 'Only this day is cancelled. ' : ''}If you already paid, upload your receipt instead.`))) act.mutate({ run: () => api.cancelOrder(order.id), done: t('订单已取消', 'Order cancelled') });
  };
  return <>
    {message && <p role="status">{message}</p>}
    {order.status === 'pending_verification' && !draft && <div className="shop-actions">
      <Button variant="outline" disabled={act.isPending} onClick={() => { setMessage(''); setDraft({ ...order.address_json }); }}>{t('改收货信息', 'Edit delivery details')}</Button>
      {isUnpaid(order) && <Button variant="outline" disabled={act.isPending} onClick={cancel}>{t('取消订单', 'Cancel order')}</Button>}
    </div>}
    {order.status === 'pending_verification' && draft && <form className="shop-editor" onSubmit={event => { event.preventDefault(); act.mutate({ run: () => api.setOrderAddress(order.id, draft), done: t('收货信息已更新', 'Delivery details updated') }); }}>
      <div className="shop-form-grid">{FIELDS.map(([key, zh, en, max]) => <Input key={key} id={`order-${key}`} label={t(zh, en)} required maxLength={max} value={draft[key] || ''} disabled={act.isPending} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />)}</div>
      {days && <p>{t(`这次一共订了 ${days} 天，会一起改。`, `This updates all ${days} days in this order.`)}</p>}
      <div className="shop-actions"><Button type="submit" loading={act.isPending}>{t('保存', 'Save')}</Button><Button type="button" variant="outline" disabled={act.isPending} onClick={() => setDraft(null)}>{t('不改了', 'Discard')}</Button></div>
    </form>}
  </>;
}
