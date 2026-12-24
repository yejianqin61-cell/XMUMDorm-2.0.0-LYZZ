/**
 * 推送载荷 → 落点（原生推送 spec §4.3、§4.4）。纯函数：不发请求、不导航。
 * 只认白名单里的类型组合与十进制正整数 ID；不接受任何 URL 或路由参数。
 */
export type PushTarget =
  | { kind: 'ignore' }
  | { kind: 'mailbox'; eventId: string }
  | { kind: 'open'; href: string; eventId: string };

const ID = /^[1-9]\d{0,15}$/;
const ROUTES: Record<string, { deepLink: string; href: (id: string) => string }> = {
  marketplace_chat: { deepLink: 'marketplace_thread', href: (id) => `/me/chat/${id}` },
  errand_taken: { deepLink: 'errand', href: (id) => `/errand/${id}` },
  activity_deadline_reminder: { deepLink: 'club_activity', href: (id) => `/clubs/activity/${id}` },
  class_reminder: { deepLink: 'class_meeting', href: () => '/tools/timetable' },
};

export function resolvePushData(data: unknown, bindingId: string | null, now: number): PushTarget {
  const payload = (data ?? {}) as Record<string, unknown>;
  const eventId = typeof payload.event_id === 'string' ? payload.event_id : '';
  // 没有本机绑定或对不上（换过账号）：什么都不做
  if (!bindingId || payload.binding_id !== bindingId || !eventId) return { kind: 'ignore' };
  const list: PushTarget = { kind: 'mailbox', eventId };
  const expires = typeof payload.expires_at === 'string' ? Date.parse(payload.expires_at) : NaN;
  const { type, deep_link: deepLink, target_id: id } = payload;
  if (payload.v !== '1' || !(expires > now) || typeof type !== 'string' || typeof id !== 'string') return list;
  if (!ID.test(id) || !Number.isSafeInteger(Number(id))) return list;
  const route = Object.prototype.hasOwnProperty.call(ROUTES, type) ? ROUTES[type] : undefined;
  return route && route.deepLink === deepLink ? { kind: 'open', href: route.href(id), eventId } : list;
}
