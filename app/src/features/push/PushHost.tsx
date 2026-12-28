/**
 * 远端推送的唯一宿主（根布局挂一次）：点通知落地、令牌轮换与启动对账。
 * 本地课表提醒仍由 ReminderNotificationHost 处理：本宿主只认带 binding_id 的载荷。
 */
import * as React from 'react';
import { useRouter } from 'expo-router';

import { useViewerId } from '@/features/blocks/useViewerId';
import { useSession } from '@/features/auth/session';
import { loadNotificationClient } from '@/features/notifications/client';
import { payloadOf } from '@/features/notifications/ReminderNotificationHost';
import { useUnread } from '@/features/mailbox/useUnread';
import { useI18n } from '@/i18n';
import { resolvePushData } from './link';
import { pushSupported, readPushState, syncPush } from './registration';

export function PushHost(): null {
  const router = useRouter();
  const { locale } = useI18n();
  const { status, isSignedIn } = useSession();
  const viewerId = useViewerId(isSignedIn);
  const { refresh } = useUnread();
  const handled = React.useRef(new Set<string>());

  React.useEffect(() => {
    if (viewerId !== null) void syncPush(viewerId, locale);
  }, [viewerId, locale]);

  React.useEffect(() => {
    if (!pushSupported() || status === 'restoring') return undefined;
    let active = true;
    const subscriptions: { remove: () => void }[] = [];
    const open = async (response: unknown) => {
      const { bindingId } = await readPushState();
      const target = resolvePushData(payloadOf(response), bindingId, Date.now());
      if (!active || target.kind === 'ignore' || handled.current.has(target.eventId)) return;
      // 会话过期：先去登录，登录后这个副作用重跑，再消费同一条
      if (!isSignedIn) { router.push('/login'); return; }
      handled.current.add(target.eventId);
      // 先落到消息列表，返回时才有落点
      router.navigate('/mailbox' as never);
      if (target.kind === 'open') router.push(target.href as never);
    };
    void loadNotificationClient().then(async (client) => {
      if (!client || !active) return;
      subscriptions.push(client.addNotificationResponseReceivedListener((response) => void open(response)));
      // 前台收到：只刷新未读，不抢焦点
      subscriptions.push(client.addNotificationReceivedListener(() => refresh()));
      subscriptions.push(client.addPushTokenListener((token) => {
        if (viewerId !== null) void syncPush(viewerId, locale, String(token.data));
      }));
      const last = await client.getLastNotificationResponseAsync?.();
      if (last) await open(last);
    }).catch(() => undefined);
    return () => {
      active = false;
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, [status, isSignedIn, viewerId, locale, router, refresh]);

  return null;
}
