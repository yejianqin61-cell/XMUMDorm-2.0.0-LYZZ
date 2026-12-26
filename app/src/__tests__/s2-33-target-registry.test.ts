/**
 * 新一轮-阶段3-01 · 通知目标类型登记（先红）
 *
 * 服务端写出的每个 `target.type` 在 App 侧都必须**显式**登记成一档结论
 * （可跳 / 失效 / 待定），不许靠「未知类型」的兜底蒙混——兜底会让新类型
 * 静默变成「App 暂无此页面」，而没有任何断言变红。
 *
 * 期望清单来源（不是从实现反推）：
 *   · `routes/notifications.js`：announcement / trending_post / campus_post / post
 *   · `services/campusNewsNotifications.js`：campus_news（01–05 交付新增）
 *   · 四角色交接口径：club / club_activity / club_post / marketplace_item /
 *     marketplace_thread / handbook_article / course_review
 *   · `services/shopNotify.js`：shop_order / shop_store
 *   · `routes/canteen.js`：product；`routes/date.js`：date_match（issue 221 逐类型核对）
 */
import { KNOWN_TARGET_TYPES, resolveTarget } from '@/features/mailbox/targets';
import type { NotificationTarget } from '@/features/mailbox/notifications';

const SERVER_TARGET_TYPES = [
  'announcement',
  'campus_news',
  'campus_post',
  'club',
  'club_activity',
  'club_post',
  'course_review',
  'date_match',
  'errand',
  'handbook_article',
  'marketplace_item',
  'marketplace_thread',
  'post',
  'product',
  'shop_order',
  'shop_store',
  'trending_post',
];

const target = (type: string): NotificationTarget => ({
  type,
  id: 7,
  title: null,
  path: '/x',
  available: true,
});

describe('通知目标类型登记（阶段3）', () => {
  it('服务端已知类型全部显式登记', () => {
    const registered = [...KNOWN_TARGET_TYPES].sort();
    expect(registered).toEqual([...SERVER_TARGET_TYPES].sort());
  });

  it('没有重复登记', () => {
    expect(new Set(KNOWN_TARGET_TYPES).size).toBe(KNOWN_TARGET_TYPES.length);
  });

  it('服务端都没见过的类型仍兜底为待定', () => {
    expect(resolveTarget(target('brand_new_type'))).toEqual({ kind: 'pending', reason: 'missing-route' });
  });

  it('商城订单：店铺取自路径，路径不对就不跳', () => {
    expect(resolveTarget({ ...target('shop_order'), path: '/shop/store/water-home/orders/7' })).toEqual({ kind: 'route', href: '/shop/water-home/orders/7' });
    expect(resolveTarget({ ...target('shop_order'), path: 'https://x.test/shop/store/a/orders/7' }).kind).toBe('pending');
  });

  it('可跳的给 href，待定的不给', () => {
    const route = resolveTarget(target('post'));
    expect(route.kind).toBe('route');
    expect(route.kind === 'route' ? route.href : null).toBe('/campus/7');

    const pending = resolveTarget(target('course_review'));
    expect(pending.kind).toBe('pending');
    expect(pending).not.toHaveProperty('href');
  });
});
