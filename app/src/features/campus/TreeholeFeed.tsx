/**
 * TreeholeFeed —— 树洞模块（广场首页第 1 页）的**唯一列表壳**
 *
 * 负责人 2026-10-18 裁决的落点：
 * - **搜索就地展开**：顶部一个搜索框外观，点开在本页展开输入（⛔ 不再跳独立搜索页）；
 * - **壳收敛为一份**：`/campus` 独立页已改为重定向，树洞只有这里一个壳；
 * - 标签筛选进**列表头部**（随内容滚走），不再是常驻占 40dp 的独立条；
 * - 帖子是一张张 surface 圆角卡，卡之间只留间距、不画分割线（第四轮视觉基线）。
 *
 * 数据与状态：分页状态机仍用 `K05 useListPagination`（⛔ 页面不自写分页状态）；
 * 滚动位置/筛选仍写 `SecondaryTabStore`（切模块回来位置还在）。
 */

import { formatWhen } from '@/shared/time';
import { onTreeholeSearch } from './treeholeSearchRequest';
import { onPostRemoved } from './postRemoved';
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Surface } from '@/components/ui/Surface';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { TranslateToggle } from '@/features/translate/TranslateToggle';
import { PanePinned } from '@/features/square/SquarePaneScroll';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { useSession } from '@/features/auth/session';
import { getQueryClient } from '@/shared/queryClient';
import { QK } from '../../../../shared/query/queryKeys';
import { getPostList, getPostTagsList, getHotPostTags } from '../../../../shared/api/posts';
import { onPostLiked } from './postLiked';
import { useCampusLike } from './useCampusActions';
import { getPostDetail, toggleLike } from '../../../../shared/api/posts';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { TreeholePostRow } from './TreeholePostRow';
import { TreeholeSearchBar } from './TreeholeSearchBar';
import { TreeholeTagFilter } from './TreeholeTagFilter';
import { toTreeholePostViewModel } from './treeholePostViewModel';
import {
  asPost,
  errorFor,
  SEARCH_MAX_LENGTH,
  TREEHOLE_PAGE_SIZE,
  type Post,
} from './campusModel';

type PostTag = { id: number; name_zh?: string; name_en?: string };

function asPostTag(value: unknown): PostTag | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const tag = value as PostTag;
  if (!Number.isSafeInteger(tag.id) || tag.id <= 0) return null;
  if (typeof tag.name_zh !== 'string' && typeof tag.name_en !== 'string') return null;
  return tag;
}

function tagLabel(tag: PostTag, locale: 'zh' | 'en'): string {
  return (locale === 'en' ? tag.name_en || tag.name_zh : tag.name_zh || tag.name_en)?.trim() || '';
}

function selectedTagId(filters: Readonly<Record<string, string | readonly string[]>>): number | null {
  const value = filters.tag;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

/** 标签目录（失败时静默隐藏筛选条，⛔ 不阻断阅读） */
function useTreeholeTags(enabled: boolean): readonly PostTag[] {
  const [tags, setTags] = React.useState<readonly PostTag[]>([]);
  React.useEffect(() => {
    if (!enabled) {
      setTags([]);
      return;
    }
    let active = true;
    // 热门在前（issue 172）：热度接口失败就按原顺序，不影响筛选条
    const hot = Promise.resolve().then(() => getHotPostTags(12)).then(
      (value) => (Array.isArray(value) ? value.map((item) => (item as { id?: unknown })?.id) : []),
      () => [] as unknown[]
    );
    void Promise.all([getPostTagsList({ limit: 20 }), hot])
      .then(([value, hotIds]) => {
        if (!active || !Array.isArray(value)) return;
        const unique = new Map<number, PostTag>();
        for (const item of value) {
          const tag = asPostTag(item);
          if (tag && tagLabel(tag, 'zh')) unique.set(tag.id, tag);
        }
        const rank = (tag: PostTag) => { const index = hotIds.indexOf(tag.id); return index < 0 ? hotIds.length : index; };
        setTags([...unique.values()].sort((a, b) => rank(a) - rank(b)));
      })
      .catch(() => {
        if (active) setTags([]);
      });
    return () => {
      active = false;
    };
  }, [enabled]);
  return tags;
}

type Snapshot = {
  rows: readonly Post[];
  page: number;
  hasMore: boolean;
  scrollOffset?: number;
};

export function TreeholeFeed({ testID = 'treehole-feed' }: { testID?: string }): React.ReactElement {
  const session = useSession();
  const identity = JSON.stringify([session.status, session.identifier, session.isSignedIn]);
  return <TreeholeFeedSession key={identity} testID={testID} identity={identity} />;
}

function TreeholeFeedSession({ testID, identity }: { testID: string; identity: string }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const client = getQueryClient();
  const session = useSession();
  const searchKey = React.useMemo(() => [
    ...QK.postsInfinite(session.isSignedIn ? '_user' : '_guest', TREEHOLE_PAGE_SIZE),
    'campusSearchState', identity,
  ], [session.isSignedIn, identity]);
  const [initial] = React.useState(() => client.getQueryData<{
    expanded: boolean; draft: string; query: string; history: readonly string[];
  }>(searchKey));
  const [expanded, setExpanded] = React.useState(initial?.expanded ?? false);
  const [draft, setDraft] = React.useState(initial?.draft ?? '');
  const [query, setQuery] = React.useState(initial?.query ?? '');
  const [history, setHistory] = React.useState<readonly string[]>(initial?.history ?? []);
  React.useEffect(() => {
    client.setQueryData(searchKey, { expanded, draft, query, history });
  }, [client, searchKey, expanded, draft, query, history]);

  // 右上角搜索图标：这里没挂载时也记着，挂载后照样展开
  React.useEffect(() => onTreeholeSearch(() => setExpanded(true)), []);

  // 打字期间不发请求：300ms 防抖后才替换结果流
  React.useEffect(() => {
    if (!expanded) return;
    const timer = setTimeout(() => setQuery(draft.trim().slice(0, SEARCH_MAX_LENGTH)), 300);
    return () => clearTimeout(timer);
  }, [draft, expanded]);

  const submit = React.useCallback((value: string) => {
    const next = value.trim().slice(0, SEARCH_MAX_LENGTH);
    setQuery(next);
    if (next) setHistory((items) => [next, ...items.filter((item) => item !== next)].slice(0, 5));
  }, []);

  // 标签目录在**模块**层取一次：Body 会按 query 重挂，若放在里面每次搜索/取消都会重请一次
  const tags = useTreeholeTags(true);

  const cancel = React.useCallback(() => {
    setExpanded(false);
    setDraft('');
    setQuery('');
  }, []);

  return (
    <View testID={testID} style={{ flex: 1, minHeight: 0 }}>
      <PanePinned pinned={<>
      <TreeholeSearchBar
        testID="campus-search"
        value={draft}
        onChangeText={setDraft}
        expanded={expanded}
        onCancel={cancel}
        onSubmit={() => submit(draft)}
        placeholder={t('screen.campus.search.placeholder')}
        cancelLabel={t('action.cancel')}
        clearLabel={t('screen.campus.search.clear')}
        historyLabel={t('screen.campus.search.history')}
        clearHistoryLabel={t('screen.campus.search.clearHistory')}
        history={history}
        onPickHistory={(value) => {
          setDraft(value);
          submit(value);
        }}
        onClearHistory={() => setHistory([])}
      />
      {query.length > 0 ? (
        <Text
          role="label"
          colorToken="text-secondary"
          style={{
            paddingHorizontal: theme.space('space_4'),
            paddingVertical: theme.space('space_1'),
          }}
        >
          {t('screen.campus.search.results')}
        </Text>
      ) : null}
      </>}>
        <TreeholeFeedBody key={query} query={query} onClearSearch={cancel} tags={tags} />
      </PanePinned>
    </View>
  );
}

function TreeholeFeedBody({
  query,
  onClearSearch,
  tags,
}: {
  query: string;
  onClearSearch: () => void;
  tags: readonly PostTag[];
}): React.ReactElement {
  const scoped = query.length === 0;
  const filterState = useListPagination({
    scope: scoped ? { primaryTab: 'square', secondaryTab: 'confession' } : undefined,
  });
  const tagId = selectedTagId(filterState.filters);
  const clearTagFilter = React.useCallback(() => filterState.setFilters({}), [filterState]);
  const tagFilter = !scoped ? undefined : (
    <TreeholeTagFilter
      tags={tags}
      selectedTagId={tagId}
      onSelect={(id) => filterState.setFilters(id === null ? {} : { tag: String(id) })}
    />
  );
  return (
    <TreeholeFeedData
      key={`${query}:${tagId ?? 'all'}`}
      query={query}
      tagId={tagId}
      tagFilter={tagFilter}
      onClearSearch={onClearSearch}
      onClearTagFilter={clearTagFilter}
    />
  );
}

function TreeholeFeedData({
  query,
  tagId,
  tagFilter,
  onClearSearch,
  onClearTagFilter,
}: {
  query: string;
  tagId: number | null;
  tagFilter?: React.ReactNode;
  onClearSearch: () => void;
  onClearTagFilter: () => void;
}): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const client = getQueryClient();
  const session = useSession();
  const scoped = query.length === 0;
  const key = React.useMemo(
    () => [
      ...QK.postsInfinite(
        session.isSignedIn ? '_user' : '_guest',
        TREEHOLE_PAGE_SIZE,
        scoped ? (tagId === null ? undefined : String(tagId)) : undefined
      ),
      'campusReadSnapshot',
      query,
      session.status,
      session.identifier,
    ],
    [scoped, session.isSignedIn, session.status, session.identifier, tagId, query]
  );
  const initial = React.useRef(client.getQueryData<Snapshot>(key));
  const snapshot = React.useRef<Snapshot>(initial.current ?? { rows: [], page: 0, hasMore: true });
  const [rows, setRows] = React.useState(snapshot.current.rows);
  // 恢复值属于当前关键词/筛选的快照，不能取另一个筛选最近写入的Tab位置。
  const [restoredScrollOffset, setRestoredScrollOffset] = React.useState(
    () => client.getQueryData<Snapshot>(key)?.scrollOffset ?? 0
  );
  const [scrollToTopSignal, setScrollToTopSignal] = React.useState(0);
  React.useEffect(() => onPostRemoved(id => {
    snapshot.current = { ...snapshot.current, rows: snapshot.current.rows.filter(row => Number(row.id) !== id) };
    client.setQueryData(key, snapshot.current);
    setRows(snapshot.current.rows);
  }), [client, key]);
  React.useEffect(() => onPostLiked((id, liked, likeCount) => {
    if (!snapshot.current.rows.some(row => row.id === id)) return;
    snapshot.current = {
      ...snapshot.current,
      rows: snapshot.current.rows.map(row => (row.id === id
        ? { ...row, user_liked: liked, ...(likeCount === null ? {} : { like_count: likeCount }) }
        : row)),
    };
    client.setQueryData(key, snapshot.current);
    setRows(snapshot.current.rows);
  }), [client, key]);
  const {
    pagination,
    dispatch,
    persistScrollOffset: persistTabScrollOffset,
    setCursor,
  } = useListPagination({
    scope: scoped ? { primaryTab: 'square', secondaryTab: 'confession' } : undefined,
    initial: { hasMore: snapshot.current.hasMore },
  });
  const persistScrollOffset = React.useCallback(
    (offset: number) => {
      snapshot.current = { ...snapshot.current, scrollOffset: offset };
      client.setQueryData(key, snapshot.current);
      if (scoped) persistTabScrollOffset(offset);
    },
    [scoped, client, key, persistTabScrollOffset]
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
        let page = mode === 'append' ? snapshot.current.page + 1 : 1;
        const lastPage = mode === 'reload' ? Math.max(1, snapshot.current.page) : page;
        const incoming: Post[] = [];
        let hasMore = true;
        // 自动失效重读当前范围，避免只取第一页丢掉用户已经阅读的后续页。
        for (; page <= lastPage; page++) {
          const data = await getPostList({
            page, pageSize: TREEHOLE_PAGE_SIZE,
            ...(query ? { q: query } : {}), ...(tagId != null ? { tagId } : {}),
          });
          if (request !== generation.current) return;
          if (!Array.isArray(data?.list) || typeof data.hasMore !== 'boolean') throw { kind: 'content' };
          incoming.push(...data.list.map(asPost));
          hasMore = data.hasMore;
          if (!hasMore || page === lastPage) break;
        }
        const unique = new Map<number, Post>();
        for (const row of mode === 'append' ? snapshot.current.rows : []) unique.set(row.id, row);
        for (const row of incoming) unique.set(row.id, row);
        const next: Snapshot = {
          rows: Array.from(unique.values()),
          page,
          hasMore,
          scrollOffset: mode === 'refresh' ? 0 : snapshot.current.scrollOffset,
        };
        snapshot.current = next;
        client.setQueryData(key, next);
        setRows(next.rows);
        setCursor(String(page));
        if (mode === 'refresh') {
          setRestoredScrollOffset(0);
          setScrollToTopSignal((signal) => signal + 1);
        }
        if (mode !== 'append') persistScrollOffset(next.scrollOffset ?? 0);
        dispatch({ type: mode === 'append' ? 'append:success' : 'refresh:success', hasMore });
      } catch (error) {
        if (request === generation.current) {
          // Query被移除后重读失败，仍保留可供详情返回恢复的旧快照。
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
    [query, tagId, key, client, dispatch, setCursor, persistScrollOffset]
  );
  React.useEffect(() => {
    if (!initial.current) void load('reload');
    return () => {
      generation.current++;
      pending.current = null;
    };
  }, [load]);
  // 发布/删除会移除缓存：已挂载的列表也必须重读，而不只是下次挂载
  React.useEffect(() => {
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === 'removed' && JSON.stringify(event.query.queryKey) === JSON.stringify(key)) {
        // 移除事件没有“用户刷新”的语义；只保留已经明确发起的刷新意图。
        const mode = pending.current === 'refresh' ? 'refresh' : 'reload';
        generation.current++;
        pending.current = null;
        void load(mode);
      }
    });
    return unsubscribe;
  }, [client, key, load]);

  const refresh = () => void load('refresh');
  const append = () => void load('append');

  const emptyAction =
    query.length > 0
      ? { label: t('action.clear'), onAction: onClearSearch }
      : tagId !== null
        ? { label: t('action.clear'), onAction: onClearTagFilter }
        : { label: t('action.goPublish'), onAction: () => router.push('/publish-center' as never) };

  const listHeader = (
    <View>
      {tagFilter}
      {pagination.errorScope === 'refresh' && rows.length > 0 ? (
        <View
          style={{
            paddingHorizontal: theme.space('space_4'),
            paddingVertical: theme.space('space_2'),
          }}
        >
          <InlineNotice
            tone="warning"
            message={t('screen.campus.read.refreshFailed')}
            actionLabel={t('action.retry')}
            onAction={refresh}
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <ListScreen
      testID="campus-list"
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
      listHeader={listHeader}
      itemSeparator={TreeholeGap}
      labels={{
        retryLabel: t('action.retry'),
        endLabel: t('screen.list.end'),
        empty: {
          kind: query.length > 0 ? 'noResult' : 'firstRun',
          title: t(query ? 'screen.campus.search.empty' : 'screen.campus.read.empty'),
          actionLabel: emptyAction.label,
          onAction: emptyAction.onAction,
        },
      }}
      renderItem={(row) => (
        <View style={{ paddingHorizontal: theme.space('space_4') }}>
          <Surface rounded="radius_large">
            <TreeholeFeedRow
              row={row}
              query={query || undefined}
              onOpen={() => router.push(`/campus/${row.id}` as never)}
              timeLabel={row.created_at ? formatWhen(row.created_at, locale) : ''}
            />
          </Surface>
        </View>
      )}
    />
  );
}

/** 帖子卡之间只留间距（视觉基线：不画分割线） */
function TreeholeGap(): React.ReactElement {
  const theme = useTheme();
  return <View style={{ height: theme.space('space_3') }} />;
}

/** 一行 = 帖子呈现 + 该行的点赞状态（列表行不加载评论） */
function TreeholeFeedRow({
  row,
  query,
  onOpen,
  timeLabel,
}: {
  row: Post;
  query?: string;
  onOpen: () => void;
  timeLabel: string;
}): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const session = useSession();
  const like = useCampusLike(row, 'confession');
  const login = useLoginSheet();
  // 登录后整个信息流按身份重挂，本行已经不在 → 直接调接口，再让列表重读
  const likeAfterLogin = async () => {
    try {
      // 接口是开关语义：先按本人身份查一次，没赞过才补
      const detail = (await getPostDetail(row.id)) as { user_liked?: unknown } | null;
      if (detail?.user_liked !== false) return;
      await toggleLike(row.id);
      await getQueryClient().invalidateQueries();
    } catch {
      // 补做失败不打扰：列表按服务端状态显示，用户可再点
    }
  };
  const onLike = () => {
    if (session.isSignedIn) like.onToggleLike();
    else login.ask('auth.sheet.like', () => void likeAfterLogin());
  };
  const notice =
    like.notice === null ? null : like.notice === 'login' ? (
      <InlineNotice
        testID={`campus-row-${row.id}-notice`}
        tone="info"
        message={t('screen.campus.write.login')}
        actionLabel={t('action.login')}
        onAction={() => router.push('/login')}
      />
    ) : (
      <InlineNotice
        testID={`campus-row-${row.id}-notice`}
        tone="danger"
        message={t(
          like.notice === 'denied' ? 'screen.campus.write.denied' : 'screen.campus.write.likeFailed'
        )}
      />
    );
  return (
    <>
    {login.sheet}
    <TreeholePostRow
      post={toTreeholePostViewModel(row)}
      timeLabel={timeLabel}
      liked={like.liked}
      likeCount={like.likeCount}
      commentCount={like.commentCount}
      onOpen={onOpen}
      onLike={onLike}
      likeNotice={notice}
      contentAccessory={<TranslateToggle kind="post" id={row.id} text={row.content ?? ''} isSignedIn={session.isSignedIn} testID={`campus-row-${row.id}-translate`} />}
      query={query}
    />
    </>
  );
}
