/**
 * WallFeed —— 万能墙模块（广场首页第 2 页）
 *
 * 与树洞的边界（宪法 4.1.1）：**只允许在导航层合并**，数据层/信息流层不得混排。
 * 因此这里完全不使用树洞的实名帖子组件：匿名投影 + 两卡（自由帖 / 招募帖）共用外壳。
 *
 * 阶段 1（2026-11-02 所有者）：旧六卡统一并入自由帖呈现；信息流是**单列纵向混排**，
 * 真实投稿走后端窗口游标，混排样板在开发预览页。
 *
 * 分页是**服务端窗口游标**（`cursor`/`older`），不是页码 —— 与树洞的 `page` 分页分开维护。
 */

import { tapFeedback } from '@/shared/haptics';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/design-system/theme';
import { useSession } from '@/features/auth/session';
import { useI18n } from '@/i18n';
import { getQueryClient } from '@/shared/queryClient';
import { QK } from '../../../../shared/query/queryKeys';
import {
  getConfession,
  getConfessionWindow,
  toggleConfessionFavorite,
  toggleConfessionLike,
} from '../../../../shared/api/confessions';
import { WallPostRow } from './WallPostRow';
import { asWall, errorFor, type Post } from './campusModel';

/** 万能墙一屏一篇的窗口大小（后端 limit 1–10） */
export const WALL_WINDOW_LIMIT = 5;
// 与详情删除回执保持同一入口；模块常量避免把不可变key交给组件内手工memo。
export const WALL_SNAPSHOT_KEY = [...QK.confessionWindow('_guest'), 'wallReadSnapshot'];

export type WallFeedSnapshot = {
  /** 固定删除回执入口不变；只有当前身份可以恢复带互动/本人标记的行。 */
  viewerIdentity?: string;
  rows: readonly Post[];
  cursor: number | null;
  hasMore: boolean;
  /** 已加载窗口数，仅用于自动失效时重读相同范围。 */
  windows?: number;
  scrollOffset?: number;
  /** 服务端已确认删除；与窗口快照同寿命，刷新/分页不得重新引入。 */
  deletedIds?: readonly number[];
  /** 从详情直接删除时可能尚无列表，标记空快照仍需首次加载。 */
  needsRefresh?: boolean;
};

export function WallFeed({ testID = 'wall-feed' }: { testID?: string }): React.ReactElement {
  const session = useSession();
  const identity = JSON.stringify([session.status, session.identifier, session.isSignedIn]);
  return (
    <WallFeedSession
      key={identity}
      testID={testID}
      identity={identity}
      isSignedIn={session.isSignedIn}
    />
  );
}

function WallFeedSession({
  testID,
  identity,
  isSignedIn,
}: {
  testID: string;
  identity: string;
  isSignedIn: boolean;
}): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const toast = useToast();
  const router = useRouter();
  const client = getQueryClient();
  const key = WALL_SNAPSHOT_KEY;
  const cached = client.getQueryData<WallFeedSnapshot>(key);
  const initial = React.useRef(cached?.viewerIdentity === identity ? cached : undefined);
  const snapshot = React.useRef<WallFeedSnapshot>(
    initial.current ?? {
      viewerIdentity: identity, rows: [], cursor: null, hasMore: true, needsRefresh: true,
      // 删除是公开内容的服务端成功事实，不因换号重新引入；旧身份的行与互动状态不复用。
      deletedIds: cached?.deletedIds,
    }
  );
  const [rows, setRows] = React.useState(snapshot.current.rows);
  const [restoredScrollOffset, setRestoredScrollOffset] = React.useState(
    () => cached?.viewerIdentity === identity ? cached.scrollOffset ?? 0 : 0
  );
  const [scrollToTopSignal, setScrollToTopSignal] = React.useState(0);
  const { pagination, dispatch, persistScrollOffset: persistTabScrollOffset, setCursor } =
    useListPagination({
      scope: { primaryTab: 'square', secondaryTab: 'wall' },
      initial: { hasMore: snapshot.current.hasMore },
    });
  const persistScrollOffset = React.useCallback(
    (offset: number) => {
      snapshot.current = { ...snapshot.current, scrollOffset: offset };
      client.setQueryData(key, snapshot.current);
      persistTabScrollOffset(offset);
    },
    [client, key, persistTabScrollOffset]
  );
  const generation = React.useRef(0),
    pending = React.useRef<'refresh' | 'append' | 'reload' | null>(null);
  const load = React.useCallback(
    async (mode: 'refresh' | 'append' | 'reload') => {
      if (
        pending.current === 'refresh' ||
        (pending.current === 'reload' && (mode !== 'refresh' || snapshot.current.rows.length === 0)) ||
        (mode === 'append' && (pending.current || !snapshot.current.hasMore))
      ) {
        return;
      }
      const request = ++generation.current;
      pending.current = mode;
      dispatch({ type: mode === 'append' ? 'append:start' : 'refresh:start' });
      try {
        let cursor = mode === 'append' ? snapshot.current.cursor : null;
        const previousWindows = snapshot.current.windows ?? Math.max(1, Math.ceil(snapshot.current.rows.length / WALL_WINDOW_LIMIT));
        const targetWindows = mode === 'reload' ? previousWindows : 1;
        let windows = 0;
        let hasMore = true;
        const incoming: Post[] = [];
        for (; windows < targetWindows;) {
          const data = await getConfessionWindow({ cursor, direction: 'older', limit: WALL_WINDOW_LIMIT });
          if (request !== generation.current) return;
          if (!Array.isArray(data?.items) || typeof data.has_older !== 'boolean') throw { kind: 'content' };
          hasMore = data.has_older;
          const nextCursor = typeof data.oldest_cursor === 'number' && Number.isSafeInteger(data.oldest_cursor) && data.oldest_cursor > 0
            ? data.oldest_cursor : null;
          // 每个窗口都校验游标进展，自动重读同样不能循环请求。
          if (hasMore && (nextCursor === null || nextCursor === cursor)) throw { kind: 'content' };
          incoming.push(...data.items.map(asWall));
          cursor = nextCursor;
          windows++;
          if (!hasMore) break;
        }
        const unique = new Map<number, Post>();
        // 在响应落地时读取最新删除回执，覆盖请求发出后发生的删除。
        const deletedIds = snapshot.current.deletedIds;
        const deleted = new Set(deletedIds);
        for (const row of mode === 'append' ? snapshot.current.rows : []) {
          if (!deleted.has(row.id)) unique.set(row.id, row);
        }
        for (const row of incoming) {
          if (!deleted.has(row.id)) unique.set(row.id, row);
        }
        const next: WallFeedSnapshot = {
          viewerIdentity: identity,
          rows: Array.from(unique.values()),
          cursor,
          hasMore,
          windows: mode === 'append' ? previousWindows + windows : windows,
          deletedIds,
          scrollOffset: mode === 'refresh' ? 0 : snapshot.current.scrollOffset,
        };
        snapshot.current = next;
        client.setQueryData(key, next);
        setRows(next.rows);
        setCursor(cursor === null ? null : String(cursor));
        if (mode === 'refresh') {
          setRestoredScrollOffset(0);
          setScrollToTopSignal((signal) => signal + 1);
        }
        if (mode !== 'append') persistScrollOffset(next.scrollOffset ?? 0);
        dispatch({ type: mode === 'append' ? 'append:success' : 'refresh:success', hasMore });
      } catch (error) {
        if (request === generation.current) {
          if (mode === 'reload') client.setQueryData(key, snapshot.current);
          dispatch({
            type: mode === 'append' ? 'append:failure' : 'refresh:failure',
            error: errorFor(error),
          });
        }
      } finally {
        if (request === generation.current) pending.current = null;
      }
    },
    [client, dispatch, key, persistScrollOffset, setCursor, identity]
  );
  React.useEffect(() => {
    if (!initial.current || initial.current.needsRefresh) void load('reload');
    return () => {
      generation.current++;
      pending.current = null;
    };
  }, [load]);

  // 详情删除会更新快照；仍挂载在返回栈中的列表也要同步，不能只在重挂时读一次。
  React.useEffect(() => {
    const snapshotKey = JSON.stringify(key);
    let publishing = false;
    return client.getQueryCache().subscribe((event) => {
      if (event.type === 'removed' && JSON.stringify(event.query.queryKey) === snapshotKey) {
        const mode = pending.current === 'refresh' ? 'refresh' : 'reload';
        generation.current++;
        pending.current = null;
        void load(mode);
        return;
      }
      if (
        publishing || event.type !== 'updated' || event.action.type !== 'success' ||
        JSON.stringify(event.query.queryKey) !== snapshotKey
      ) return;
      const next = client.getQueryData<WallFeedSnapshot>(key);
      if (next?.viewerIdentity !== undefined && next.viewerIdentity !== identity) return;
      if (next && next !== snapshot.current) {
        // 缓存可能已 GC，但列表仍挂载。仅含删除回执的空快照不能清空现有其他行。
        const deletedIds = [...new Set([...(snapshot.current.deletedIds ?? []), ...(next.deletedIds ?? [])])];
        const merged = next.needsRefresh ? {
          ...snapshot.current,
          deletedIds,
          rows: snapshot.current.rows.filter((row) => !deletedIds.includes(row.id)),
        } : next;
        snapshot.current = merged;
        setRows(merged.rows);
        if (merged !== next) {
          // setQueryData 也会同步通知此订阅；结构共享可能返回旧对象，不能用引用变化防重入。
          publishing = true;
          try {
            snapshot.current = client.setQueryData<WallFeedSnapshot>(key, merged) ?? merged;
          } finally {
            publishing = false;
          }
        }
      }
    });
  }, [client, key, load, identity]);

  /** 只改当前身份快照里的一行；详情页回写也走同一个键。 */
  const patchRow = React.useCallback(
    (id: number, patch: Partial<Post>) => {
      const next = {
        ...snapshot.current,
        rows: snapshot.current.rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
      };
      snapshot.current = next;
      client.setQueryData(key, next);
      setRows(next.rows);
    },
    [client, key]
  );

  const pendingInteraction = React.useRef(new Set<number>());

  const login = useLoginSheet();
  /** 登录后续做：先按本人身份查一次，没点过才补点（接口是开关语义） */
  const interactAfterLogin = async (id: number, kind: 'like' | 'favorite'): Promise<void> => {
    try {
      const detail = (await getConfession(id)) as { liked?: unknown; favorited?: unknown } | null;
      if (kind === 'like' && detail?.liked === false) await toggleConfessionLike(id);
      if (kind === 'favorite' && detail?.favorited === false) await toggleConfessionFavorite(id);
    } catch {
      toast.show({ message: t(kind === 'like' ? 'screen.campus.write.likeFailed' : 'wall.feed.favoriteFailed'), tone: 'danger' });
    }
    // 登录后信息流按身份重挂，本实例的刷新函数已失效 → 丢掉快照，让在屏的那一份重读
    client.removeQueries({ queryKey: WALL_SNAPSHOT_KEY });
  };

  /**
   * 信息流点赞 / 收藏：先乐观改这一行，失败回滚并提示。
   * 未登录时只引导去登录，不发请求（权限最终仍由后端校验）。
   */
  const toggleInteraction = async (id: number, kind: 'like' | 'favorite'): Promise<void> => {
    if (!isSignedIn) {
      login.ask(kind === 'like' ? 'auth.sheet.like' : 'auth.sheet.favorite', () => void interactAfterLogin(id, kind));
      return;
    }
    if (pendingInteraction.current.has(id)) return;
    const row = snapshot.current.rows.find((item) => item.id === id);
    if (!row) return;
    pendingInteraction.current.add(id);
    const before = { liked: row.liked, favorited: row.favorited, like_count: row.like_count };
    try {
      if (kind === 'like') {
        patchRow(id, {
          liked: row.liked !== true,
          like_count: Math.max(0, (row.like_count ?? 0) + (row.liked === true ? -1 : 1)),
        });
        const data = await toggleConfessionLike(id);
        if (data?.confession_id !== id || typeof data?.liked !== 'boolean') {
          throw new Error('Invalid like response');
        }
        if (data.liked) tapFeedback();
        patchRow(id, {
          liked: data.liked,
          ...(typeof data.like_count === 'number' ? { like_count: Math.max(0, data.like_count) } : {}),
        });
      } else {
        patchRow(id, { favorited: row.favorited !== true });
        const data = await toggleConfessionFavorite(id);
        if (data?.confession_id !== id || typeof data?.favorited !== 'boolean') {
          throw new Error('Invalid favorite response');
        }
        if (data.favorited) tapFeedback();
        patchRow(id, { favorited: data.favorited });
      }
    } catch {
      patchRow(id, before);
      toast.show({
        message: t(
          kind === 'like' ? 'screen.campus.write.likeFailed' : 'wall.feed.favoriteFailed'
        ),
        tone: 'danger',
      });
    } finally {
      pendingInteraction.current.delete(id);
    }
  };

  const refresh = () => void load('refresh');
  const append = () => void load('append');

  return (
    <>
    {login.sheet}
    <ListScreen
      testID={testID}
      data={rows}
      keyExtractor={(row) => String(row.id)}
      pagination={pagination}
      restoredScrollOffset={restoredScrollOffset}
      scrollToTopSignal={scrollToTopSignal}
      onScrollOffset={persistScrollOffset}
      onRefresh={refresh}
      onEndReached={append}
      onRetryRefresh={refresh}
      onRetryAppend={append}
      scrollFallback
      listHeader={(
        <View>
          {pagination.errorScope === 'refresh' && rows.length > 0 ? (
            <View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
              <InlineNotice
                tone="warning"
                message={t('screen.campus.read.refreshFailed')}
                actionLabel={t('action.retry')}
                onAction={refresh}
              />
            </View>
          ) : null}
        </View>
      )}
      labels={{
        retryLabel: t('action.retry'),
        endLabel: t('screen.list.end'),
        empty: {
          kind: 'firstRun',
          title: t('wall.feed.emptyReal'),
          actionLabel: t('action.goPublish'),
          onAction: () => router.push('/publish-center' as never),
        },
      }}
      renderItem={(row) => (
        <WallPostRow
          post={row}
          onOpen={() => router.push(`/campus/wall/${row.id}` as never)}
          onLike={() => void toggleInteraction(row.id, 'like')}
          onFavorite={() => void toggleInteraction(row.id, 'favorite')}
          onComment={() => router.push(`/campus/wall/${row.id}` as never)}
        />
      )}
    />
    </>
  );
}
