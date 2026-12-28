/**
 * 会话列表（`M-11` 的数据区）—— `/me/chat` 与信箱「交易」分类**共用一份**
 *
 * 为什么抽出来（阶段D-01 / R-16）：
 *   · 契约规定「交易 Tab 仅列二手私聊会话」，于是信箱的交易分类和「我的 · 私信」是**同一种列表**；
 *   · 复制一份就意味着两处各自维护游标、四态与行渲染，⛔ 那正是 9.14 要防的重复套壳；
 *   · 因此页面级 `Screen` 留在各自宿主，本文件只管**取数 + 四态 + 行**。
 *
 * 取数：`listMyChatThreads({ limit, cursor })` → `readThreadPage` 归一化，
 *      ⛔ 游标只从服务端拿，没有 `nextCursor` 就停止追加（阶段 B-03）。
 */

import * as React from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { ListScreen, useListPagination, type ListScope } from '@/components/ui/ListScreen';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { formatWhen } from '@/shared/time';
import { getUploadUrl } from '../../../../shared/api/config';
import { listMyChatThreads } from '../../../../shared/api/marketplace';
import {
  conversationPeerName,
  conversationSubtitle,
  conversationTitle,
  hasUnread,
  mergeThreadRows,
  readThreadPage,
  toMailboxError,
  type ChatThreadRow,
} from './conversations';

export type ConversationListProps = {
  /**
   * 列表状态的归属：`(一级格, 二级格)`。不给就不做滚动位置/游标持久化。
   * ⛔ 不要在两个宿主体内 `new` 第二套状态仓库（R2 的落点是应用级单例）。
   */
  scope?: ListScope;
};

export function ConversationList({ scope }: ConversationListProps): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [rows, setRows] = React.useState<readonly ChatThreadRow[]>([]);
  /** 服务端游标：第一页刷新时清空，追加时带上（阶段 B-03） */
  const cursorRef = React.useRef<string | null>(null);
  const { pagination, dispatch, restoredScrollOffset, persistScrollOffset } =
    useListPagination({ scope });

  const load = React.useCallback(
    async (mode: 'refresh' | 'append') => {
      if (mode === 'append' && cursorRef.current === null) {
        dispatch({ type: 'append:success', hasMore: false });
        return;
      }
      dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
      try {
        const payload = await listMyChatThreads({
          limit: 30,
          ...(mode === 'append' && cursorRef.current ? { cursor: cursorRef.current } : {}),
        });
        const page = readThreadPage(payload);
        cursorRef.current = page.nextCursor;
        setRows((previous) =>
          mode === 'refresh' ? page.rows : mergeThreadRows(previous, page.rows)
        );
        dispatch({
          type: mode === 'refresh' ? 'refresh:success' : 'append:success',
          hasMore: page.hasMore,
        });
      } catch (error) {
        dispatch({
          type: mode === 'refresh' ? 'refresh:failure' : 'append:failure',
          error: toMailboxError(error),
        });
      }
    },
    [dispatch]
  );

  /**
   * **聚焦时重取第一页**（阶段D-01）：从会话页返回后，会话行的未读数必须跟着变；
   * 否则用户读完消息回到列表，行上还挂着旧角标 —— 那是"未读与会话行不一致"。
   * ⛔ 不本地扣减：数字仍由服务端 `unread_count` 决定。
   */
  useFocusEffect(
    React.useCallback(() => {
      void load('refresh');
    }, [load])
  );

  return (
    <View style={{ flex: 1 }}>
      <ListScreen
        testID="conversations-list"
        data={rows}
        keyExtractor={(row) => String(row.thread_id)}
        pagination={pagination}
        onRefresh={() => void load('refresh')}
        onEndReached={() => void load('append')}
        onRetryRefresh={() => void load('refresh')}
        onRetryAppend={() => void load('append')}
        restoredScrollOffset={restoredScrollOffset}
        onScrollOffset={persistScrollOffset}
        labels={{
          empty: {
            kind: 'firstRun',
            title: t('mailbox.conversations.empty.title'),
            description: t('mailbox.conversations.empty.description'),
            actionLabel: t('mailbox.conversations.empty.action'),
            // 文案是「去看二手」→ 落点必须是二手列表（原实现指向 `/canteen`）
            onAction: () => router.push('/market'),
          },
          errorActionLabel: t('action.retry'),
          retryLabel: t('action.retry'),
          endLabel: t('mailbox.conversations.end'),
        }}
        renderItem={(row) => {
          const peerName = conversationPeerName(row, t('mailbox.conversations.peerFallback'));
          const title = conversationTitle(row, t('mailbox.conversations.untitled'));
          const last = conversationSubtitle(row, t('mailbox.conversations.noMessage'));
          return (
            <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_2') }}>
              <Card
                testID={`conversation-${row.thread_id}`}
                variant="interactive"
                padding="space_3"
                accessibilityLabel={`${peerName} ${title} ${last}`}
                onPress={() => router.push({ pathname: '/me/chat/[threadId]', params: { threadId: String(row.thread_id) } })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
                  <Avatar size="space_12" uri={row.peer.avatar ? getUploadUrl(row.peer.avatar) : undefined} fallbackText={peerName} />
                  <View style={{ flex: 1, minWidth: 0, gap: theme.space('space_1') }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
                      <Text role="label" emphasis="strong" colorToken="text-primary" numberOfLines={1} style={{ flex: 1 }}>{peerName}</Text>
                      <Text role="caption" colorToken="text-muted">{formatWhen(row.last_message_at, locale)}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
                      <Text role="body" colorToken="text-secondary" numberOfLines={1} style={{ flex: 1 }}>{last}</Text>
                      {hasUnread(row) ? <Badge count={row.unread_count} tone="accent" /> : null}
                    </View>
                    <View style={{ alignSelf: 'flex-start', backgroundColor: theme.color['bg-sunken'].value, borderRadius: theme.radius('radius_small'), paddingHorizontal: theme.space('space_2') }}>
                      <Text role="caption" colorToken="text-secondary" numberOfLines={1}>{title}</Text>
                    </View>
                  </View>
                </View>
              </Card>
            </View>
          );
        }}
      />
    </View>
  );
}
