import { SHOP_CATEGORIES } from '@shared/constants/shop';
export { money } from '@shared/utils/shop';
export const categories = SHOP_CATEGORIES;
export const statuses = { pending_verification: ['待商家接单', 'Awaiting merchant acceptance'], confirmed: ['已确认', 'Confirmed'], preparing: ['备货中', 'Preparing'], delivering: ['配送中', 'Delivering'], completed: ['已完成', 'Completed'], cancelled: ['已取消', 'Cancelled'] };
export const transitions = { pending_verification: ['confirmed', 'cancelled'], confirmed: ['preparing', 'cancelled'], preparing: ['delivering', 'cancelled'], delivering: ['completed'], completed: [], cancelled: [] };
export const localized = (value, key, isZh) => value?.[`${key}_${isZh ? 'zh' : 'en'}`] || '';
