/**
 * 提醒通知的公共导航宿主（阶段C-02，R-2）
 *
 * 全 App **只在根布局挂一次**：前台收到通知点击、或冷启动取到上次点击，
 * 都交给 `resolveReminderTarget`（与通知目标共用的唯一映射）决定要不要跳、跳到哪。
 * ⛔ 不在页面里各挂一份监听；⛔ 不在这里解析载荷结构。
 */

import * as React from 'react';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';

import { useSession } from '@/features/auth/session';
import { timetableIdentity } from '@/features/tools/cacheIdentity';
import { reminderOwnerFromScope } from '@/features/tools/reminders/scheduler';
import { resolveReminderTarget } from '@/features/mailbox/targets';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n';

/** 从通知响应里取出的业务载荷（结构判断交给映射函数，⛔ 这里不猜字段） */
export function payloadOf(response: unknown): unknown {
  const data = (response as { notification?: { request?: { content?: { data?: unknown } } } } | null)
    ?.notification?.request?.content?.data;
  return data ?? null;
}

/**
 * 一条响应的稳定去重键。
 *
 * 优先用通知自带的 `identifier`；没有就退到载荷的稳定序列化——
 * ⛔ 不用对象引用：同一条通知的响应在"冷启动读取"与"监听投递"里是两个对象。
 */
function responseKey(response: unknown): string {
  const identifier = (response as { notification?: { request?: { identifier?: unknown } } } | null)
    ?.notification?.request?.identifier;
  if (typeof identifier === 'string' && identifier !== '') return identifier;
  try {
    return JSON.stringify(payloadOf(response));
  } catch {
    return 'unknown';
  }
}

export function ReminderNotificationHost(): null {
  const router = useRouter();
  const toast = useToast();
  const { t } = useI18n();
  const { status } = useSession();
  // ⚠️ 载荷里写的是 `user:<编号>`，必须用同一个算法得到的值比对。
  // 曾经拿登录名（session.identifier）去比，两者永远不等，每一条都提示「提醒已失效」。
  const owner = status === 'signedIn' ? reminderOwnerFromScope(timetableIdentity().scope) : null;
  const consumed = React.useRef(new Set<string>());

  React.useEffect(() => {
    // 冷启动时登录态还没恢复：先不消费这次点击，恢复后本副作用会重跑
    if (status === 'restoring') return undefined;
    let active = true;
    const navigate = (response: unknown): void => {
      if (!active) return;
      // 同一条响应只能消费一次：登录态变化会让下面的副作用重跑，
      // 冷启动读取与监听投递也可能拿到同一条（两个对象、同一内容）。
      const key = responseKey(response);
      if (consumed.current.has(key)) return;
      consumed.current.add(key);
      const route = resolveReminderTarget(payloadOf(response), owner);
      if (route.kind === 'route') {
        router.push(route.href as never);
        return;
      }
      // 目标失效：一句话说明，别让用户以为点了没反应。
      // 「不是我的」（ignore）保持安静：用户并没有点过一条属于他的通知。
      if (route.kind === 'unavailable') {
        toast.show({ message: t('tools.reminders.notice.unavailable') });
      }
    };

    // 冷启动：App 未运行时用户点了通知，响应只在"最后一条"里
    void Notifications.getLastNotificationResponseAsync?.()
      .then((response) => {
        if (response) navigate(response);
      })
      .catch(() => undefined);

    const subscription = Notifications.addNotificationResponseReceivedListener(navigate);
    return () => {
      active = false;
      subscription.remove();
    };
  }, [status, owner, router]);

  return null;
}
