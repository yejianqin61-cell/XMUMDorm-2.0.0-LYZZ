import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { shopApi } from '@shared/api/shop';
import { useAuth } from '../../context/AuthContextState';
import { useLanguage } from '../../context/LanguageContextState';
import { loginPath } from '../../utils/loginReturn';
import Button from '../../components/ui/Button';
import ShopOrderNotes from './ShopOrderNotes';
import { localized, money, orderStatus, orderTime } from './shopLabels';
import './Shop.css';

/** 所有店的订单放在一起，点进去还是各店的订单详情 */
export default function ShopMyOrders() {
  const { isZh } = useLanguage();
  const { user, isLoggedIn } = useAuth();
  const location = useLocation();
  const [page, setPage] = useState(1);
  const t = (zh, en) => isZh ? zh : en;
  const orders = useQuery({ queryKey: ['shop', 'my-orders', user?.id, page], queryFn: () => shopApi.myOrders(page), enabled: isLoggedIn });
  return <section className="shop-page">
    <h1>{t('我的订单（所有店）', 'My orders (all stores)')}</h1>
    <Link to="/shop">{t('返回商城', 'Back to shop')}</Link>
    {!isLoggedIn && <p><Link to={loginPath(location)}>{t('登录后查看', 'Sign in to view')}</Link></p>}
    {orders.isLoading && <p role="status">{t('加载中…', 'Loading…')}</p>}
    {orders.error && <p role="alert">{orders.error.message}<Button onClick={() => orders.refetch()}>{t('重试', 'Retry')}</Button></p>}
    {orders.data?.orders.length === 0 && <p>{t('还没有订单', 'No orders yet')}</p>}
    {orders.data?.orders.map(order => <article className="shop-order" key={order.id}>
      <div className="shop-order-top"><strong>{localized(order.merchant, 'name', isZh)} #{order.id}</strong><span className="shop-status">{orderStatus(order, isZh)}</span></div>
      <p>{order.slot_json.delivery_date} · {localized(order.slot_json, 'label', isZh)} · {money(order.total_cents)}</p>
      <p>{t('下单时间', 'Ordered')}：{orderTime(order.created_at, isZh)}</p>
      <ShopOrderNotes order={order} isZh={isZh} />
      <Link to={`/shop/store/${order.merchant.slug}/orders/${order.id}`}>{t('订单详情', 'View order')}</Link>
    </article>)}
    {(page > 1 || orders.data?.has_more) && <div className="shop-actions"><Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('上一页', 'Previous')}</Button><span>{page}</span><Button variant="outline" disabled={!orders.data?.has_more} onClick={() => setPage(page + 1)}>{t('下一页', 'Next')}</Button></div>}
  </section>;
}
