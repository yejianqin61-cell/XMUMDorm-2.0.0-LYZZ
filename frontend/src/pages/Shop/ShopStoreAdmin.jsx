import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { shopApi } from '@shared/api/shop';
import { useAuth } from '../../context/AuthContextState';
import { useLanguage } from '../../context/LanguageContextState';
import Button from '../../components/ui/Button';
import './Shop.css';
import ShopCoupons from './ShopCoupons';

export default function ShopStoreAdmin(){
 const {user}=useAuth();
 const {isZh}=useLanguage();
 const t=(zh,en)=>isZh?zh:en;
 const [message,setMessage]=useState('');
 const [couponStore,setCouponStore]=useState(null);
 const qc=useQueryClient();
 const stores=useQuery({queryKey:['shop','admin','stores'],queryFn:shopApi.adminStores,enabled:user?.role==='admin',retry:false});
 const remove=useMutation({mutationFn:shopApi.deleteStore,onSuccess:()=>{setMessage(t('店铺已删除，历史订单和付款记录已保留。','Store deleted. Historical orders and payment records were preserved.'));qc.invalidateQueries({queryKey:['shop']});},onError:error=>setMessage(error.message)});
 const change=useMutation({mutationFn:({run})=>run(),onSuccess:(_data,{done})=>{setMessage(done);qc.invalidateQueries({queryKey:['shop']});},onError:error=>setMessage(error.message)});
 if(user?.role!=='admin')return <section className="shop-page"><h1>{t('需要管理员权限','Admin access required')}</h1><Link to="/shop">{t('返回商城','Back to shop')}</Link></section>;
 return <section className="shop-page">
  <header className="shop-heading"><h1>{t('商城店铺管理','Shop store management')}</h1><Link to="/myzone/admin">{t('管理员后台','Admin panel')}</Link></header>
  <p>{t('停用和删除都会立即下架店铺，历史订单和付款记录保留。删除的店铺可以恢复。','Disabling or deleting a store takes it offline immediately and keeps its orders and payment records. Deleted stores can be restored.')}</p>
  {message&&<p role="status" className="shop-notice">{message}</p>}
  {stores.isLoading&&<p role="status">{t('正在加载店铺…','Loading stores…')}</p>}
  {stores.error&&<p role="alert">{t('店铺列表加载失败：','Unable to load stores: ')}{stores.error.message}<Button variant="outline" onClick={()=>stores.refetch()}>{t('重试','Retry')}</Button></p>}
  {stores.data?.map(store=>{const name=isZh?store.name_zh:store.name_en;const busy=remove.isPending||change.isPending;return <Fragment key={store.id}><article className="shop-order shop-store-admin-row">
   <div><strong>{name}</strong><p>{store.slug} · {store.deleted_at?t('已删除','Deleted'):store.enabled?t('营业中','Enabled'):t('已停用','Disabled')}</p><p>{t('店主','Owner')}：{store.owners||t('无','None')}</p></div>
   {store.deleted_at?<Button variant="outline" disabled={busy} onClick={()=>{if(window.confirm(t(`恢复「${name}」？恢复后立即重新上架。`,`Restore “${name}”? It goes back online immediately.`)))change.mutate({run:()=>shopApi.restoreStore(store.id),done:t('店铺已恢复','Store restored')});}}>{t('恢复店铺','Restore store')}</Button>:<>
    {!!store.enabled&&<Link to={`/shop/store/${store.slug}`}>{t('查看店铺','View store')}</Link>}
    <Link to={`/shop/store/${store.slug}/manage`}>{t('进入管理','Manage')}</Link>
    <Button variant="outline" onClick={()=>setCouponStore(couponStore===store.id?null:store.id)}>{t('优惠券','Coupons')}</Button>
    <Button variant="outline" disabled={busy} onClick={()=>{if(!store.enabled||window.confirm(t(`停用「${name}」？顾客看不到店铺、不能下单；商家仍可处理已有订单。`,`Disable “${name}”? Customers cannot see it or order. The merchant can still handle existing orders.`)))change.mutate({run:()=>shopApi.setStoreEnabled(store.id,!store.enabled),done:store.enabled?t('店铺已停用','Store disabled'):t('店铺已启用','Store enabled')});}}>{store.enabled?t('停用','Disable'):t('启用','Enable')}</Button>
    <Button variant="outline" disabled={busy} onClick={()=>{const username=window.prompt(t(`把「${name}」交给哪个商家账号？请填用户名。原来的店主（${store.owners||'无'}）将不能再管理。`,`Which merchant account takes over “${name}”? Enter the username. The current owner (${store.owners||'none'}) loses access.`))?.trim();if(username)change.mutate({run:()=>shopApi.setStoreOwner(store.id,username),done:t(`店主已换成 ${username}`,`Owner changed to ${username}`)});}}>{t('换店主','Change owner')}</Button>
    <Button variant="danger" loading={remove.isPending&&remove.variables===store.id} disabled={busy} onClick={()=>{if(window.confirm(t(`确定删除「${store.name_zh}」吗？店铺会下架，历史订单和付款记录保留，之后可以恢复。`,`Delete “${store.name_en}”? It goes offline. Orders and payment records are kept, and it can be restored later.`)))remove.mutate(store.id);}}>{t('删除店铺','Delete store')}</Button></>}
  </article>
  {couponStore===store.id&&<div className="shop-order"><h2>{name}</h2><Button variant="outline" onClick={()=>setCouponStore(null)}>{t('关闭','Close')}</Button><ShopCoupons slug={store.slug} isZh={isZh}/></div>}</Fragment>;})}
  {stores.data?.length===0&&<p>{t('目前没有店铺。','There are no stores.')}</p>}
 </section>;
}
