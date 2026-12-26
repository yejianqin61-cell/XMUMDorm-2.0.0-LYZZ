/**
 * 信箱页：互动 / 私信 / 系统 三栏。
 *   · 互动、系统是通知卡（按天分段，同一对象的赞/评论合并），可一直往下翻；
 *   · 私信是会话列表（与 `/me/chat` 同一实现），⛔ 不给通知的批量动作（它们不能代替读会话）；
 *   · 「全部已读」「清空」收在右上角菜单，列表上不放按钮。
 */

import * as React from 'react';
import Bell from 'lucide-react-native/icons/bell';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Heart from 'lucide-react-native/icons/heart';
import Megaphone from 'lucide-react-native/icons/megaphone';
import MessageSquare from 'lucide-react-native/icons/message-square';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { AlertDialog } from '@/components/ui/AlertDialog';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { Screen } from '@/components/ui/Screen';
import { PushPrompt } from '@/features/push/PushSetting';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { offlineRead, useOfflineStale } from '@/shared/offline';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import {
  clearNotificationsByCategory,
  getNotifications,
  getUnreadSummary,
  markNotificationsReadBatch,
} from '../../../../shared/api/notifications';
import {
  NOTIFICATION_CATEGORIES,
  chunkIds,
  isClearable,
  normalizeNotificationPage,
  unreadCountsByCategory,
  unreadIds,
  type NotificationCategory,
  type NotificationRow,
} from './notifications';
import { ConversationList } from './ConversationList';
import { toMailboxError } from './conversations';
import { resolveTarget } from './targets';
import { buildFeed, type NoticeGroup } from './feed';
import { NoticeCard } from './NoticeCard';
import { readTokenSync, subscribeToken } from '@/features/auth/tokenStore';
import { useUnread } from './useUnread';

/**
 * 通知目标 → App 内路由（阶段3-03 起**唯一实现在 `./targets`**）。
 * 这里保留同名导出，供既有调用方/用例使用。
 */
export { resolveNotificationRoute } from './targets';

/** 「交易」分类的会话列表状态归属（R2：滚动位置/游标按 `(一级格, 二级格)` 各存一份） */
const TRADE_SCOPE = { primaryTab: 'mailbox', secondaryTab: 'conversations' } as const;

const PAGE_SIZE = 30;
const CATEGORY_ICONS = { interaction: Heart, transaction: MessageSquare, system: Megaphone };

export function MailboxScreen(): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const theme = useTheme();
  const { refresh: refreshUnread } = useUnread();

  const [category, setCategory] = React.useState<NotificationCategory>('interaction');
  const [rows, setRows] = React.useState<readonly NotificationRow[]>([]);
  const [counts, setCounts] = React.useState<Record<string, number>>({});
  const [clearOpen, setClearOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  /** 当前列表属于哪一类、翻到第几页；换类后迟到的响应丢掉 */
  const listRef = React.useRef<{ category: NotificationCategory; page: number }>({ category: 'interaction', page: 1 });
  /** 交易分类列的是会话，不是通知（阶段D-01 / R-16） */
  const isTrade = category === 'transaction';
  const cached = useOfflineStale(`notices:${category}`);
  const { pagination, dispatch, restoredScrollOffset, persistScrollOffset } = useListPagination({
    scope: { primaryTab: 'mailbox', secondaryTab: category },
  });

  /** `merge`：翻过页后回到信箱，只更新第一页，不把已经翻出来的旧消息收回去 */
  const load = React.useCallback(
    async (mode: 'refresh' | 'append' | 'merge', which: NotificationCategory) => {
      if (mode !== 'append' && listRef.current.category !== which) {
        listRef.current = { category: which, page: 1 };
        setRows([]);
      }
      const next = mode === 'append' ? listRef.current.page + 1 : 1;
      if (mode !== 'merge') dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
      const fetch = () => getNotifications({ page: next, pageSize: PAGE_SIZE, category: which });
      try {
        const payload = next === 1 ? await offlineRead(`notices:${which}`, fetch) : await fetch();
        if (listRef.current.category !== which) return;
        const page = normalizeNotificationPage(payload);
        const ids = new Set(page.list.map((row) => row.id));
        const oldest = Math.min(...ids);
        setRows((previous) => {
          if (mode === 'append') {
            const seen = new Set(previous.map((row) => row.id));
            return [...previous, ...page.list.filter((row) => !seen.has(row.id))];
          }
          if (mode === 'merge' && page.hasMore) {
            return [...page.list, ...previous.filter((row) => !ids.has(row.id) && row.id < oldest)];
          }
          return page.list;
        });
        setCounts(page.unreadByCategory);
        if (mode === 'merge' && page.hasMore) return;
        listRef.current.page = next;
        dispatch({ type: mode === 'append' ? 'append:success' : 'refresh:success', hasMore: page.hasMore });
      } catch (error) {
        if (listRef.current.category !== which || mode === 'merge') return;
        dispatch({
          type: mode === 'refresh' ? 'refresh:failure' : 'append:failure',
          error: toMailboxError(error),
        });
      }
    },
    [dispatch]
  );

  /**
   * 交易分类不加载通知页 —— 它的分类角标改读服务端未读汇总（契约 L83-85）。
   * ⛔ 拿不到就不主张：保留上一次已知值，不伪造一个 0。
   */
  const loadCounts = React.useCallback(async () => {
    try {
      setCounts(unreadCountsByCategory(await getUnreadSummary()));
    } catch {
      // 静默：角标来自服务端，取不到时页面显示上一次的值而不是猜一个数字
    }
  }, []);

  /**
   * 阶段3-04：**聚焦时重取第一页**（避免展示旧摘要/旧未读）。
   * 首次进入由同一个 focus 生效；⛔ 不做本地扣减，也不伪造成功。
   * 阶段D-01：交易分类在这里只重取角标，列表由 `ConversationList` 自己的聚焦刷新负责。
   */
  useFocusEffect(
    React.useCallback(() => {
      if (isTrade) {
        void loadCounts();
        return;
      }
      const paged = listRef.current.category === category && listRef.current.page > 1;
      void load(paged ? 'merge' : 'refresh', category);
    }, [load, loadCounts, category, isTrade])
  );
  // 「消息」Tab 在启动时就挂载了（那时多半还没登录）：登录/换号后必须重新拉，否则一直停在旧的失败上
  const [token, setToken] = React.useState<string | null>(() => readTokenSync());
  React.useEffect(() => subscribeToken(setToken), []);

  const previousToken = React.useRef(token);
  React.useEffect(() => {
    if (previousToken.current === token) return;
    previousToken.current = token;
    if (isTrade) {
      void loadCounts();
      return;
    }
    void load('refresh', category);
  }, [load, loadCounts, category, isTrade, token]);

  /** 点开一张卡：卡里的未读一起标掉（乐观更新 + 重新拉汇总，⛔ 不本地递减角标） */
  const markRead = React.useCallback(
    async (group: NoticeGroup) => {
      const ids = unreadIds(group.rows);
      if (ids.length === 0) return;
      const marked = new Set(ids);
      setRows((previous) => previous.map((item) => (marked.has(item.id) ? { ...item, isRead: true } : item)));
      try {
        for (const batch of chunkIds(ids)) await markNotificationsReadBatch(batch);
      } finally {
        refreshUnread();
        void loadCounts();
      }
    },
    [refreshUnread, loadCounts]
  );

  const onPressCard = React.useCallback(
    (group: NoticeGroup) => {
      void markRead(group);
      const resolution = resolveTarget(group.rows[0].target);
      if (resolution.kind === 'route') router.push(resolution.href);
    },
    [markRead, router]
  );

  /**
   * 全部已读（issue 221）：列表只显示前 50 条，所以向服务端要这一类的**全部未读**，读完为止。
   * ⛔ 同一批 id 再次出现（服务端没记上）就停，不空转。
   */
  const markAllRead = React.useCallback(async () => {
    setRows((previous) => previous.map((row) => ({ ...row, isRead: true })));
    const seen = new Set<number>();
    try {
      for (;;) {
        const payload = await getNotifications({ page: 1, pageSize: 50, category, is_read: 0 });
        const ids = unreadIds(normalizeNotificationPage(payload).list).filter((id) => !seen.has(id));
        if (ids.length === 0) break;
        for (const id of ids) seen.add(id);
        for (const batch of chunkIds(ids)) await markNotificationsReadBatch(batch);
      }
    } catch {
      // 失败不假装成功：下面的刷新会把没读掉的条目和数字拿回来
    } finally {
      refreshUnread();
      await load('refresh', category);
    }
  }, [category, load, refreshUnread]);

  const clearCurrentCategory = React.useCallback(async () => {
    setClearOpen(false);
    try {
      await clearNotificationsByCategory(category);
    } finally {
      await load('refresh', category);
      refreshUnread();
    }
  }, [category, load, refreshUnread]);

  const categoryOptions = React.useMemo(
    () =>
      NOTIFICATION_CATEGORIES.map((key) => ({
        key,
        labelKey: `mailbox.category.${key}` as Parameters<typeof t>[0],
        count: counts[key] ?? 0,
      })),
    [counts]
  );

  const canClear = rows.some((row) => isClearable(row.type));
  const canMarkRead = unreadIds(rows).length > 0 || (counts[category] ?? 0) > 0;
  const feed = React.useMemo(() => buildFeed(rows), [rows]);

  return (
    <Screen
      testID="screen-mailbox"
      titleKey="screen.mailbox"
      bottomMode="tabbar"
      tabBarHeight={0}
      topBarActions={isTrade ? undefined : (
        <IconButton testID="mailbox-more" Icon={Ellipsis} accessibilityLabel={t('mailbox.more')} onPress={() => setMenuOpen(true)} />
      )}
    >
      <View style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_2') }}>
          <PushPrompt />
        </View>
        {/* 分类 = **页内筛选**（P2B-05 裁决），所以不进 `tabs` 槽位（4.8.1-R4） */}
        <UnderlineFilter
          testID="mailbox-categories"
          options={categoryOptions}
          icons={CATEGORY_ICONS}
          selectedKey={category}
          onSelect={(next) => setCategory(next as NotificationCategory)}
        />

        {isTrade ? (
          <ConversationList scope={TRADE_SCOPE} />
        ) : (
          <ListScreen
            tabs={cached ? <OfflineBanner testID="mailbox-stale" variant="stale" message={t('offline.stale')} actionLabel={t('action.refresh')} onAction={() => void load('refresh', category)} /> : undefined}
            testID="mailbox-list"
            data={feed}
            keyExtractor={(item) => item.key}
            pagination={pagination}
            onRefresh={() => void load('refresh', category)}
            onEndReached={() => void load('append', category)}
            onRetryRefresh={() => void load('refresh', category)}
            onRetryAppend={() => void load('append', category)}
            restoredScrollOffset={restoredScrollOffset}
            onScrollOffset={persistScrollOffset}
            labels={{
              empty: {
                kind: 'firstRun', icon: Bell,
                title: t('mailbox.empty.title'),
                description: t('mailbox.empty.description'),
              },
              errorActionLabel: t('action.retry'),
              retryLabel: t('action.retry'),
              endLabel: t('mailbox.conversations.end'),
            }}
            renderItem={(item) => (
              <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_2') }}>
                {item.type === 'section'
                  ? <Text role="caption" emphasis="strong" colorToken="text-muted" style={{ paddingTop: theme.space('space_1') }}>{t(`mailbox.section.${item.section}`)}</Text>
                  : <NoticeCard group={item.group} onPress={() => onPressCard(item.group)} />}
              </View>
            )}
          />
        )}
      </View>

      <ActionSheet
        testID="mailbox-menu"
        visible={menuOpen}
        cancelLabel={t('action.cancel')}
        onCancel={() => setMenuOpen(false)}
        actions={[
          { key: 'read', label: t('mailbox.markAllRead'), disabled: !canMarkRead },
          { key: 'clear', label: t('mailbox.clear.title'), danger: true, disabled: !canClear },
        ]}
        onSelect={(key) => {
          setMenuOpen(false);
          if (key === 'read') void markAllRead();
          else setClearOpen(true);
        }}
      />

      <AlertDialog
        testID="mailbox-clear-dialog"
        visible={clearOpen}
        variant="danger"
        title={t('mailbox.clear.title')}
        body={t('mailbox.clear.body')}
        confirmLabel={t('mailbox.clear.confirm')}
        cancelLabel={t('action.cancel')}
        onCancel={() => setClearOpen(false)}
        onConfirm={() => void clearCurrentCategory()}
      />
    </Screen>
  );
}
