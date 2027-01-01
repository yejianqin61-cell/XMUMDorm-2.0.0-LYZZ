import { SHOP_CATEGORIES } from '@shared/constants/shop';
export { money } from '@shared/utils/shop';
export const categories = SHOP_CATEGORIES;
export const statuses = { pending_verification: ['待商家接单', 'Awaiting merchant acceptance'], confirmed: ['已确认', 'Confirmed'], preparing: ['备货中', 'Preparing'], delivering: ['配送中', 'Delivering'], completed: ['已完成', 'Completed'], cancelled: ['已取消', 'Cancelled'] };
export const transitions = { pending_verification: ['confirmed', 'cancelled'], confirmed: ['preparing', 'cancelled'], preparing: ['delivering', 'cancelled'], delivering: ['completed'], completed: [], cancelled: [] };
// 这种语言没填就用另一种
export const localized = (value, key, isZh) => value?.[`${key}_${isZh ? 'zh' : 'en'}`] || value?.[`${key}_${isZh ? 'en' : 'zh'}`] || '';
// 「名称 · 规格」，规格没填就只有名称
export const nameWithSpec = (item, isZh) => [localized(item, 'name', isZh), localized(item, 'spec', isZh)].filter(Boolean).join(' · ');
// 商家点错时能退回的一步，与 services/shop.js 的 STEP_BACK 一致
export const stepBack = { preparing: 'confirmed', delivering: 'preparing', completed: 'delivering' };
export const isUnpaid = order => order.status === 'pending_verification' && !order.has_proof;
export const orderStatus = (order, isZh) => (isUnpaid(order) ? ['待付款', 'Awaiting payment'] : statuses[order.status])?.[isZh ? 0 : 1];
export const orderTime = (value, isZh) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString(isZh ? 'zh-CN' : 'en-GB', { timeZone: 'Asia/Kuala_Lumpur', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
};
