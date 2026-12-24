/**
 * CampusScreens —— 校园内容（树洞 / 万能墙）的**页面组合层**
 *
 * 本文件只做三件事：
 * 1. 把广场首页的模块入口接到 `TreeholeFeed` / `WallFeed`（**壳只有一份**）；
 * 2. 详情页：**原生 Header**（宪法 4.3）+ 单列平铺正文 + 评论串 + **粘性底栏评论输入**；
 * 3. 举报走 Header 右上 `⋯`（唯一入口，负责人 2026-10-18 裁决）。
 *
 * ⛔ 不在这里拼 HeroUI 原语、不自己画返回按钮、不自己算 insets。
 */

import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { resumeIfOff } from '@/features/auth/resumeIfOff';
import * as React from 'react';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

import { ActionSheet } from '@/components/ui/ActionSheet';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { CommentComposer } from '@/components/ui/CommentComposer';
import { CommentThread } from '@/components/ui/CommentThread';
import { Divider } from '@/components/ui/Divider';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { LoadingState } from '@/components/ui/LoadingState';
import { ReportSheet } from '@/components/ui/ReportSheet';
import { Screen, useScreenInsets } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { useSession } from '@/features/auth/session';
import type { AppError } from '@/i18n/errors';
import { emitPostRemoved } from './postRemoved';
import { toggleLike, getPostDetail, deletePost } from '../../../../shared/api/posts';
import { toggleConfessionFavorite, toggleConfessionLike, deleteConfession, getConfession } from '../../../../shared/api/confessions';
import { getQueryClient } from '@/shared/queryClient';
import { QK } from '../../../../shared/query/queryKeys';
import { formatPostTime } from '../../../../shared/utils/formatTime';
import { asPost, asWall, errorFor, type Post } from './campusModel';
import { useBlockUser } from '@/features/blocks/useBlockUser';
import { useViewerId } from '@/features/blocks/useViewerId';
import { TreeholeFeed } from './TreeholeFeed';
import { WallFeed, WALL_SNAPSHOT_KEY, type WallFeedSnapshot } from './WallFeed';
import { TreeholePostDetail } from './TreeholePostDetail';
import { TranslateToggle } from '../translate/TranslateToggle';
import type { TreeholeImageSaveOptions } from './TreeholeImageSaveControls';
import { toTreeholePostViewModel } from './treeholePostViewModel';
import { WallFreePostText } from './WallFreePostBody';
import { useCampusActions } from './useCampusActions';
import type { CampusReportReason } from './useCampusReport';

export type CampusKind = 'confession' | 'wall';

/** 万能墙分享深链（所有者 2026-11-09 确认：xmumdorm://campus/wall/:id） */
export function wallShareLink(id: number): string {
  return `xmumdorm://campus/wall/${id}`;
}

/** 广场首页的模块入口：树洞 / 万能墙互斥（宪法 4.1.1） */
export function CampusFeed({ kind }: { kind: CampusKind }): React.ReactElement {
  return kind === 'confession' ? <TreeholeFeed /> : <WallFeed />;
}

/**
 * 发布成功后返回的落点（纯函数，可测）：`published` 时**必须 replace 到广场**，
 * 否则返回会回到"发布表单/发布中心"，用户会以为自己又要发一遍。
 */
export function detailBackTarget(published: boolean): '/' | null {
  return published ? '/' : null;
}

const REPORT_REASONS = [
  'spam',
  'fraud',
  'abuse',
  'nsfw',
  'trolling',
  'privacy',
  'illegal_trade',
  'other',
] as const;

const REPORT_REASON_KEYS = {
  spam: 'screen.campus.report.spam',
  fraud: 'screen.campus.report.fraud',
  abuse: 'screen.campus.report.abuse',
  nsfw: 'screen.campus.report.nsfw',
  trolling: 'screen.campus.report.trolling',
  privacy: 'screen.campus.report.privacy',
  illegal_trade: 'screen.campus.report.illegal_trade',
  other: 'screen.campus.report.other',
} as const;

export type CampusDetailScreenProps = {
  postId: string;
  kind?: CampusKind;
  /** 发布成功后进入详情：返回一律回广场（不得回到发布表单） */
  published?: boolean;
  imageSave?: TreeholeImageSaveOptions;
  /** 通知定位过来的评论 id（阶段A-07）：只负责展开与标出，滚动归详情页自己 */
  comment?: string;
};

export function CampusDetailScreen({
  postId,
  kind = 'confession',
  published = false,
  imageSave,
  comment,
}: CampusDetailScreenProps): React.ReactElement {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { handleAuthFailure, status: sessionStatus, identifier, isSignedIn } = useSession();
  const identity = JSON.stringify(kind === 'wall' ? [sessionStatus, identifier, isSignedIn] : []);
  const scope = JSON.stringify([kind, postId, identity]);
  const scopeRef = React.useRef(scope);
  React.useLayoutEffect(() => { scopeRef.current = scope; }, [scope]);
  const client = getQueryClient();
  const detailKey = React.useMemo(() => QK.confessionDetail(Number(postId), identity), [postId, identity]);
  const theme = useTheme();
  const toast = useToast();
  const [post, setPost] = React.useState<Post | null>(null);
  const [postIdentity, setPostIdentity] = React.useState<string | null>(null);
  const [error, setError] = React.useState<AppError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [reportOpen, setReportOpen] = React.useState(false);
  const [reportReason, setReportReason] = React.useState<string | null>(null);
  const [reportDetail, setReportDetail] = React.useState('');
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<'login' | 'denied' | 'retry' | null>(null);
  const [deleteOperation, setDeleteOperation] = React.useState<{ identity: string; postId: string } | null>(null);
  const deleting = deleteOperation?.identity === identity && deleteOperation.postId === postId;
  const deleteLocked = React.useRef(false);
  const [deleteCommentId, setDeleteCommentId] = React.useState<string | null>(null);
  const [commentReportReason, setCommentReportReason] = React.useState<string | null>(null);
  const [commentReportDetail, setCommentReportDetail] = React.useState('');
  const scrollRef = React.useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const generation = React.useRef(0);
  const readPending = React.useRef<number | null>(null);
  const loginRequired = React.useRef<string | null>(null);

  const showUnavailable = React.useCallback(() => {
    generation.current++;
    readPending.current = null;
    setPost(null);
    setPostIdentity(null);
    setError({ kind: 'content' });
    setLoading(false);
    setMenuOpen(false);
    setDeleteOpen(false);
    setDeleteError(null);
  }, []);

  React.useEffect(() => {
    if (kind !== 'wall') return;
    const key = JSON.stringify(detailKey);
    return client.getQueryCache().subscribe((event) => {
      if (
        event.type === 'updated' && event.action.type === 'success' &&
        JSON.stringify(event.query.queryKey) === key && event.query.state.data === null &&
        scope === scopeRef.current
      ) showUnavailable();
    });
  }, [client, detailKey, kind, scope, showUnavailable]);

  const load = React.useCallback(async () => {
    // null 是成功删除后的详情失效结果；undefined 仍代表尚未确认，必须正常取数。
    if (kind === 'wall' && client.getQueryData(detailKey) === null) {
      showUnavailable();
      return;
    }
    if (readPending.current !== null) return;
    const request = ++generation.current;
    readPending.current = request;
    const current = () => request === generation.current && scope === scopeRef.current;
    setPost(null);
    setPostIdentity(null);
    setError(null);
    setLoading(true);
    setMenuOpen(false);
    setDeleteOpen(false);
    setDeleteError(null);
    try {
      if (!/^[1-9]\d*$/.test(postId) || !Number.isSafeInteger(Number(postId))) throw { kind: 'content' };
      const row =
        kind === 'wall'
          ? asWall(await getConfession(Number(postId)))
          : asPost(await getPostDetail(Number(postId)));
      if (row.id !== Number(postId)) throw { kind: 'content' };
      if (current()) {
        if (kind === 'wall' && client.getQueryData(detailKey) === null) {
          showUnavailable();
          return;
        }
        setPost(row);
        setPostIdentity(identity);
        loginRequired.current = null;
      }
    } catch (failure) {
      if (!current()) return;
      setError(errorFor(failure));
      const status = (failure as { status?: unknown } | null)?.status;
      if (kind === 'wall' && status === 401) {
        loginRequired.current = postId;
        setDeleteError('login');
        setLoading(false);
        await handleAuthFailure(failure).catch(() => undefined);
      } else if (kind === 'wall' && status === 403) {
        setDeleteError('denied');
      }
    } finally {
      if (current()) {
        readPending.current = null;
        setLoading(false);
      }
    }
  }, [postId, kind, identity, scope, handleAuthFailure, client, detailKey, showUnavailable]);
  const login = useLoginSheet();
  const loadRef = React.useRef(load);
  loadRef.current = load;

  React.useEffect(() => {
    if (kind === 'wall') return;
    void load();
    return () => {
      generation.current++;
      readPending.current = null;
    };
  }, [load, kind]);

  useFocusEffect(React.useCallback(() => {
    if (kind !== 'wall') return;
    if (loginRequired.current === postId && !isSignedIn) {
      // 取消登录仍可再次恢复；不带失效身份重读，也不保留请求中状态。
      setLoading(false);
      setDeleteError('login');
    } else {
      void load();
    }
    return () => {
      generation.current++;
      readPending.current = null;
    };
  }, [kind, postId, isSignedIn, load]));

  const actions = useCampusActions(post, kind);

  // 匿名的万能墙不提供屏蔽（屏蔽 spec R5）
  const viewerId = useViewerId(kind !== 'wall' && isSignedIn);
  const authorId = kind !== 'wall' ? post?.author?.id : undefined;
  const canBlock = Boolean(authorId && viewerId && authorId !== viewerId);

  /**
   * 详情里的点赞 / 收藏 / 评论数回写信息流快照：
   * 返回列表时不应看到旧计数；快照键与删除回执共用同一个。
   */
  React.useEffect(() => {
    if (kind !== 'wall' || post === null || postIdentity !== identity) return;
    const target = post.id;
    const { liked, favorited, likeCount, commentCount } = actions.interactions;
    client.setQueryData<WallFeedSnapshot>(WALL_SNAPSHOT_KEY, (previous) => {
      if (!previous) return previous;
      const rows = previous.rows.map((row) =>
        row.id === target
          ? {
              ...row,
              liked,
              favorited,
              ...(likeCount === null ? {} : { like_count: likeCount }),
              ...(commentCount === null ? {} : { comment_count: commentCount }),
            }
          : row
      );
      return { ...previous, rows };
    });
  }, [
    kind,
    post,
    postIdentity,
    identity,
    client,
    actions.interactions.liked,
    actions.interactions.favorited,
    actions.interactions.likeCount,
    actions.interactions.commentCount,
  ]);

  React.useEffect(() => {
    setMenuOpen(false);
    setDeleteOpen(false);
    setDeleteError(null);
    setReportOpen(false);
    setReportReason(null);
    setReportDetail('');
  }, [postId, kind]);

  React.useEffect(() => {
    if (actions.report.state !== 'success') return;
    setReportOpen(false);
    // 回执统一走全局 Toast（旧实现树洞用 HeroUI Toast、万能墙用自有 Toast，两套视觉）
    toast.show({ message: t('screen.campus.report.success'), tone: 'success' });
  }, [actions.report.state, toast, t]);

  const commentReportHandled = React.useRef(false);
  React.useEffect(() => {
    if (actions.comments.report.state !== 'success') {
      commentReportHandled.current = false;
      return;
    }
    if (commentReportHandled.current) return;
    commentReportHandled.current = true;
    actions.comments.report.close();
    setCommentReportReason(null);
    setCommentReportDetail('');
    toast.show({ message: t('screen.campus.report.success'), tone: 'success' });
  }, [actions.comments.report.state, actions.comments.report.close, t, toast]);

  /** 分享只带深链与一句邀请，不泄露匿名墙的任何身份字段 */
  const shareWallPost = React.useCallback(async (): Promise<void> => {
    if (post === null) return;
    const link = wallShareLink(post.id);
    try {
      // iOS 用 url 字段带链接（Android 只看 message）
      await Share.share({ message: t('wall.share.message', { link }), url: link });
    } catch {
      toast.show({ message: t('wall.share.failed'), tone: 'danger' });
    }
  }, [post, t, toast]);

  const reportReasons = REPORT_REASONS.map((value) => ({
    value,
    label: t(REPORT_REASON_KEYS[value]),
  }));
  const reportMessage = ['failed', 'denied', 'invalid', 'login'].includes(actions.report.state)
    ? t(
        actions.report.state === 'login'
          ? 'screen.campus.write.login'
          : actions.report.state === 'denied'
            ? 'screen.campus.write.denied'
            : 'screen.campus.report.failed'
      )
    : undefined;

  const state: 'loading' | 'error' | 'empty' | 'content' = loading
    ? 'loading'
    : error?.kind === 'content'
      ? 'empty'
      : error
        ? 'error'
        : post
          ? 'content'
          : 'empty';

  const backToFeed = React.useCallback(() => {
    const target = detailBackTarget(published);
    if (target !== null) router.replace(target as never);
    else if (router.canGoBack()) router.back();
    else router.replace((kind === 'wall' ? '/?tab=wall' : '/') as never);
  }, [kind, published, router]);

  // 树洞自己的帖子：删除入口在详情页菜单里
  const ownTreehole = kind !== 'wall' && Boolean(authorId && viewerId && authorId === viewerId);
  const removeTreeholePost = React.useCallback(async (): Promise<void> => {
    if (deleteLocked.current || !ownTreehole) return;
    deleteLocked.current = true;
    setDeleteOpen(false);
    try {
      await deletePost(Number(postId));
      emitPostRemoved(Number(postId));
      backToFeed();
    } catch {
      toast.show({ message: t('me.posts.delete.failed'), tone: 'danger' });
    } finally {
      deleteLocked.current = false;
    }
  }, [ownTreehole, postId, backToFeed, toast, t]);

  const block = useBlockUser(authorId, post?.author?.nickname || post?.author?.username || '', backToFeed);

  const removeWallPost = React.useCallback(async (): Promise<void> => {
    if (
      deleteLocked.current || !isSignedIn || postIdentity !== identity || !post?.is_mine ||
      client.getQueryData(detailKey) === null
    ) return;
    deleteLocked.current = true;
    const operation = { identity, postId };
    const request = generation.current;
    const deletedId = Number(postId);
    setDeleteOpen(false);
    setDeleteError(null);
    setDeleteOperation(operation);
    try {
      const acknowledgement = await deleteConfession(deletedId);
      if (!acknowledgement || typeof acknowledgement !== 'object' || (acknowledgement as { status?: unknown }).status !== 0) {
        throw new Error('Invalid delete acknowledgement');
      }
      // 先记录导航资格；发布详情失效结果会使当前读取 generation 失效。
      const shouldReturn = request === generation.current && scope === scopeRef.current;
      const snapshotKey = WALL_SNAPSHOT_KEY;
      client.setQueryData<WallFeedSnapshot>(snapshotKey, (previous) => {
        const snapshot = previous ?? { rows: [], cursor: null, hasMore: true, needsRefresh: true };
        return {
          ...snapshot,
          rows: snapshot.rows.filter((row) => row.id !== deletedId),
          deletedIds: [...new Set([...(snapshot.deletedIds ?? []), deletedId])],
        };
      });
      // 成功事实按原账号/内容保存。订阅只更新匹配详情，不导航无关页或新账号。
      client.setQueryData<null>(QK.confessionDetail(deletedId, identity), null);
      if (shouldReturn) backToFeed();
    } catch (failure) {
      if (request !== generation.current || scope !== scopeRef.current) return;
      // shared API 的 Error.status 是 HTTP 状态；403 也用于非作者，不能统一按登录过期处理。
      const status = (failure as { status?: unknown } | null)?.status;
      if (status === 401) {
        loginRequired.current = postId;
        setDeleteError('login');
        // 即使凭据存储清理失败，页内登录恢复入口仍可用。
        await handleAuthFailure(failure).catch(() => undefined);
      } else if (status === 403) {
        setDeleteError('denied');
      } else if (status === 404) {
        // 失败回执只切换详情失效态；不写成功删除标记，也不乐观删除列表。
        setPost(null);
        setError({ kind: 'content' });
      } else {
        setDeleteError('retry');
      }
    } finally {
      // 请求的锁随真实请求结束；聚焦切换只让结果失效，不能提前允许重复删除。
      deleteLocked.current = false;
      setDeleteOperation((current) => current === operation ? null : current);
    }
  }, [backToFeed, handleAuthFailure, postId, identity, scope, isSignedIn, postIdentity, post?.is_mine, client, detailKey]);

  const deleteNotice = deleteError ? (
    <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_2') }}>
      <InlineNotice
        testID="wall-delete-notice"
        tone="danger"
        message={t(
          deleteError === 'login' ? 'auth.expired'
            : deleteError === 'denied' ? 'screen.campus.write.denied'
              : 'screen.campus.read.deleteFailed'
        )}
        actionLabel={t(
          deleteError === 'login' ? 'action.login'
            : deleteError === 'denied' ? 'screen.campus.read.backToList'
              : 'action.retry'
        )}
        onAction={
          deleteError === 'login' ? () => router.push('/login')
            : deleteError === 'denied' ? backToFeed : () => setDeleteOpen(true)
        }
      />
    </View>
  ) : null;

  const headerOptions = React.useMemo(
    () => ({
      headerShown: true,
      title: kind === 'wall' ? t('screen.campus.read.wallTitle') : t('screen.campus.read.post'),
      headerStyle: { backgroundColor: theme.color['bg-canvas'].value },
      headerTintColor: theme.color['text-primary'].value,
      headerTitleStyle: { color: theme.color['text-primary'].value },
      headerShadowVisible: false,
      headerBackButtonDisplayMode: 'minimal' as const,
      gestureEnabled: !published,
      ...(published
        ? {
            headerLeft: () => (
              <HeaderIconButton
                testID="campus-detail-back"
                label={t('action.back')}
                onPress={backToFeed}
                ios="chevron.left"
                android="arrow_back"
              />
            ),
          }
        : {}),
      ...(post !== null
        ? {
            headerRight: () => (
              <HeaderIconButton
                testID="campus-detail-more"
                label={t('screen.campus.read.moreActions')}
                onPress={() => setMenuOpen(true)}
                ios="ellipsis"
                android="more_vert"
              />
            ),
          }
        : {}),
    }),
    [backToFeed, kind, post, published, t, theme]
  );

  const vm = post ? toTreeholePostViewModel(post) : null;
  const timeLabel =
    post && post.created_at ? formatPostTime(post.created_at, { locale, absolute: true }) : '';

  const likeNotice =
    actions.likeNotice === null ? null : actions.likeNotice === 'login' ? (
      <InlineNotice
        testID="campus-detail-like-notice"
        tone="info"
        message={t('screen.campus.write.login')}
        actionLabel={t('action.login')}
        onAction={() => router.push('/login')}
      />
    ) : (
      <InlineNotice
        testID="campus-detail-like-notice"
        tone="danger"
        message={t(
          actions.likeNotice === 'denied'
            ? 'screen.campus.write.denied'
            : actions.likeNotice === 'favoriteFailed'
              ? 'wall.feed.favoriteFailed'
              : 'screen.campus.write.likeFailed'
        )}
      />
    );

  const composeNotice =
    actions.composeNotice === null ? null : actions.composeNotice === 'login' ? (
      <InlineNotice
        testID="campus-composer-notice"
        tone="info"
        message={t('screen.campus.write.login')}
        actionLabel={t('action.login')}
        onAction={() => router.push('/login')}
      />
    ) : (
      <InlineNotice
        testID="campus-composer-notice"
        tone="danger"
        message={t(
          actions.composeNotice === 'denied'
            ? 'screen.campus.write.denied'
            : 'screen.campus.write.sendFailed'
        )}
      />
    );

  const composer = (
    <View
      style={{
        paddingHorizontal: theme.space('space_2'),
        paddingTop: theme.space('space_2'),
        gap: theme.space('space_1'),
      }}
    >
      {composeNotice}
      <CommentComposer
        testID="campus-composer"
        value={actions.draft}
        onChangeText={actions.setDraft}
        placeholder={t('screen.campus.write.placeholder')}
        sendLabel={t('screen.campus.write.send')}
        onSend={actions.send}
        sending={actions.sending}
        maxLength={kind === 'wall' ? 500 : undefined}
        replyContext={actions.replyContext}
      />
    </View>
  );

  const commentCount = actions.interactions.commentCount ?? actions.comments.nodes.length;

  return (
    <>
      <Stack.Screen options={headerOptions} />
      <Screen
        testID="campus-detail"
        topMode="none"
        bottomMode="none"
        footer={state === 'content' ? composer : undefined}
      >
        {state === 'content' && vm !== null ? (
          <ScrollView
            ref={scrollRef}
            style={{ flex: 1, minHeight: 0 }}
            contentInsetAdjustmentBehavior="never"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: theme.space('space_6') }}
          >
            {login.sheet}
            {deleting ? <LoadingState testID="wall-delete-pending" variant="spinner" /> : null}
            {deleteNotice}
            <TreeholePostDetail
              onAuthor={authorId ? () => router.push(`/users/${authorId}` as never) : undefined}
              imageSave={imageSave}
              post={vm}
              timeLabel={timeLabel}
              liked={actions.interactions.liked}
              likeCount={actions.interactions.likeCount}
              commentCount={actions.interactions.commentCount}
              onLike={() => {
                if (isSignedIn) actions.onToggleLike();
                else login.ask('auth.sheet.like', () => void resumeIfOff(
                  async () => kind === 'wall'
                    ? ((await getConfession(Number(postId))) as { liked?: boolean } | null)?.liked
                    : ((await getPostDetail(Number(postId))) as { user_liked?: boolean } | null)?.user_liked,
                  () => (kind === 'wall' ? toggleConfessionLike(Number(postId)) : toggleLike(Number(postId))),
                  () => loadRef.current()
                ));
              }}
              onComment={() => scrollRef.current?.scrollToEnd({ animated: true })}
              favorited={actions.interactions.favorited}
              {...(kind === 'wall'
                ? { onFavorite: () => {
                    if (isSignedIn) actions.onToggleFavorite();
                    else login.ask('auth.sheet.favorite', () => void resumeIfOff(
                      async () => ((await getConfession(Number(postId))) as { favorited?: boolean } | null)?.favorited,
                      () => toggleConfessionFavorite(Number(postId)),
                      () => loadRef.current()
                    ));
                  }, favoriteLabel: t('screen.campus.read.favorite') }
                : {})}
              anonymous={kind === 'wall'}
              wallContent={
                kind === 'wall' ? <WallFreePostText content={vm.content} id={vm.id} savedStyle={post?.poster_style} /> : undefined
              }
              likeNotice={likeNotice}
              contentAccessory={
                kind === 'wall' ? undefined : <TranslateToggle kind="post" id={vm.id} text={vm.content} isSignedIn={isSignedIn} testID="campus-detail-translate" />
              }
            />

            <Divider />

            <View
              style={{
                paddingHorizontal: theme.space('space_4'),
                paddingTop: theme.space('space_3'),
                paddingBottom: theme.space('space_2'),
                gap: theme.space('space_2'),
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
                <Text role="label" emphasis="strong" colorToken="text-primary">
                  {t('screen.campus.read.commentsCount', { count: commentCount })}
                </Text>
                <View style={{ flex: 1 }} />
                {kind === 'wall' ? (
                  <View
                    testID="campus-comments-sort"
                    accessibilityLabel={t('screen.campus.read.sortLabel')}
                    style={{ flexDirection: 'row', gap: theme.space('space_3') }}
                  >
                    {(['hot', 'latest'] as const).map((value) => {
                      const selected = actions.comments.sort === value;
                      return (
                        <Pressable
                          key={value}
                          testID={`campus-comments-sort-${value}`}
                          onPress={() => actions.comments.setSort(value)}
                          accessibilityRole="button"
                          accessibilityLabel={t(
                            value === 'hot' ? 'screen.campus.read.sortHot' : 'screen.campus.read.sortLatest'
                          )}
                          accessibilityState={{ selected }}
                          style={{ minHeight: theme.touchTarget, justifyContent: 'center' }}
                        >
                          <Text role="caption" colorToken={selected ? 'text-brand' : 'text-secondary'}>
                            {t(
                              value === 'hot' ? 'screen.campus.read.sortHot' : 'screen.campus.read.sortLatest'
                            )}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>
              {actions.comments.deleteFailed ? (
                <InlineNotice
                  testID="campus-comment-delete-notice"
                  tone="danger"
                  message={t('screen.campus.read.deleteCommentFailed')}
                />
              ) : null}
              {actions.comments.notice === null ? null : (
                <InlineNotice
                  testID="campus-comment-action-notice"
                  tone={actions.comments.notice === 'featureLimit' ? 'warning' : 'danger'}
                  message={t(
                    actions.comments.notice === 'likeFailed'
                      ? 'screen.campus.read.commentLikeFailed'
                      : actions.comments.notice === 'featureLimit'
                        ? 'screen.campus.read.featureLimit'
                        : 'screen.campus.read.featureFailed',
                    actions.comments.notice === 'featureLimit' ? { count: 3 } : undefined
                  )}
                />
              )}
            </View>

            <View style={{ paddingHorizontal: theme.space('space_4') }}>
              {actions.comments.loading && actions.comments.nodes.length === 0 ? (
                <LoadingState variant="skeleton" rows={3} testID="campus-detail-comments-loading" />
              ) : actions.comments.error && actions.comments.nodes.length === 0 ? (
                <InlineNotice
                  testID="campus-detail-comments-error"
                  tone="danger"
                  message={t('screen.campus.read.commentsFailed')}
                  actionLabel={t('action.retry')}
                  onAction={actions.comments.retry}
                />
              ) : actions.comments.nodes.length === 0 ? (
                <Text role="body" colorToken="text-muted" testID="campus-detail-comments-empty">
                  {t('screen.campus.read.noComments')}
                </Text>
              ) : (
                <CommentThread
                  testID="campus-detail-comments"
                  nodes={actions.comments.nodes}
                  targetId={comment}
                  onReply={actions.comments.onReply}
                  allowNestedReply={kind === 'wall'}
                  renderContentAccessory={
                    kind === 'wall'
                      ? undefined
                      : (node) => (
                          <TranslateToggle kind="comment" id={Number(node.id)} text={node.content} isSignedIn={isSignedIn} testID={`campus-detail-translate-${node.id}`} />
                        )
                  }
                  onDelete={kind === 'wall' ? (id: string) => setDeleteCommentId(id) : undefined}
                  {...(kind === 'wall'
                    ? {
                        onToggleLike: actions.comments.onToggleLike,
                        onToggleFeature: actions.comments.onToggleFeature,
                        onReportComment: (id: string) => {
                          setCommentReportReason(null);
                          setCommentReportDetail('');
                          actions.comments.report.open(id);
                        },
                      }
                    : {})}
                  labels={{
                    anonymous: t('screen.campus.read.anonymous'),
                    deleteLabel: t('screen.campus.read.delete'),
                    replyLabel: t('screen.campus.read.reply'),
                    likeLabel: t('screen.campus.read.like'),
                    moreReplies: (count: number) => String(count),
                    collapse: t('screen.campus.read.collapse'),
                    authorBadge: t('screen.campus.read.authorBadge'),
                    mineBadge: t('screen.campus.read.mineBadge'),
                    featuredBadge: t('screen.campus.read.featuredBadge'),
                    feature: t('screen.campus.read.feature'),
                    unfeature: t('screen.campus.read.unfeature'),
                    reportComment: t('screen.campus.read.reportComment'),
                    replyToDeleted: t('screen.campus.read.replyToDeleted'),
                    replyTo: (name: string) => t('screen.campus.read.replyToAnonymous', { name }),
                    replyToSeparator: t('screen.campus.read.replySeparator'),
                  }}
                />
              )}
            </View>

            {block.dialog}
            <DetailSheetHost
              blockAction={canBlock ? { label: t('me.block.action'), onPress: () => { setMenuOpen(false); block.ask(); } } : undefined}
              menuOpen={menuOpen}
              onCloseMenu={() => setMenuOpen(false)}
              onReport={() => {
                setMenuOpen(false);
                setReportOpen(true);
              }}
              onEdit={
                kind === 'wall' && isSignedIn && postIdentity === identity && post?.is_mine
                  ? () => {
                    setMenuOpen(false);
                    router.push({ pathname: '/publish/[type]', params: { type: 'wall', edit: String(post.id) } });
                  }
                  : undefined
              }
              editLabel={t('wall.write.edit')}
              shareAction={
                kind === 'wall' && post !== null
                  ? {
                      label: t('wall.action.share'),
                      onPress: () => {
                        setMenuOpen(false);
                        void shareWallPost();
                      },
                    }
                  : undefined
              }
              deleteAction={
                ownTreehole
                  ? { label: t('screen.campus.read.delete'), onPress: () => { setMenuOpen(false); setDeleteOpen(true); } }
                  : kind === 'wall' && isSignedIn && postIdentity === identity && post?.is_mine
                  ? {
                      label: t('screen.campus.read.delete'),
                      disabled: deleteOperation !== null || deleteError === 'login' || deleteError === 'denied',
                      onPress: () => {
                        setMenuOpen(false);
                        setDeleteOpen(true);
                      },
                    }
                  : undefined
              }
              reportOpen={reportOpen}
              reportReasons={reportReasons}
              reportReason={reportReason}
              onReportReason={setReportReason}
              reportDetail={reportDetail}
              onReportDetail={setReportDetail}
              reportBusy={actions.report.state === 'sending'}
              reportMessage={reportMessage}
              reportAction={
                actions.report.state === 'login'
                  ? {
                      label: t('screen.campus.write.login'),
                      onPress: () => {
                        setReportOpen(false);
                        router.push('/login');
                      },
                    }
                  : undefined
              }
              onSubmitReport={() => {
                if (reportReason) {
                  void actions.report.submit(reportReason as CampusReportReason, reportDetail);
                }
              }}
              onCancelReport={() => setReportOpen(false)}
              reportLabels={{
                title: t('screen.campus.read.report'),
                reason: t('screen.campus.report.reason'),
                detail: t('screen.campus.report.detail'),
                submit: t('screen.campus.read.report'),
                cancel: t('action.cancel'),
              }}
              menuLabels={{
                title: t('screen.campus.read.moreActions'),
                report: t('screen.campus.read.report'),
                cancel: t('action.cancel'),
              }}
            />
            <AlertDialog
              testID="wall-delete-dialog"
              visible={deleteOpen}
              variant="danger"
              title={t('screen.campus.read.delete')}
              body={t('screen.campus.read.deleteBody')}
              confirmLabel={t('screen.campus.read.delete')}
              cancelLabel={t('action.cancel')}
              onCancel={() => setDeleteOpen(false)}
              onConfirm={() => { void (ownTreehole ? removeTreeholePost() : removeWallPost()); }}
            />
            <ReportSheet
              visible={actions.comments.report.targetId !== null}
              reasons={reportReasons}
              reason={commentReportReason}
              detail={commentReportDetail}
              onReason={setCommentReportReason}
              onDetail={setCommentReportDetail}
              onSubmit={() => {
                if (commentReportReason) {
                  void actions.comments.report.submit(
                    commentReportReason as CampusReportReason,
                    commentReportDetail
                  );
                }
              }}
              onCancel={() => actions.comments.report.close()}
              busy={actions.comments.report.state === 'sending'}
              message={
                ['failed', 'denied', 'invalid', 'login'].includes(actions.comments.report.state)
                  ? t(
                      actions.comments.report.state === 'login'
                        ? 'screen.campus.write.login'
                        : actions.comments.report.state === 'denied'
                          ? 'screen.campus.write.denied'
                          : 'screen.campus.report.failed'
                    )
                  : undefined
              }
              action={
                actions.comments.report.state === 'login'
                  ? {
                      label: t('screen.campus.write.login'),
                      onPress: () => {
                        actions.comments.report.close();
                        router.push('/login');
                      },
                    }
                  : undefined
              }
              labels={{
                title: t('screen.campus.read.reportComment'),
                reason: t('screen.campus.report.reason'),
                detail: t('screen.campus.report.detail'),
                submit: t('screen.campus.read.report'),
                cancel: t('action.cancel'),
              }}
              maxDetailLength={1000}
            />
            <AlertDialog
              testID="wall-comment-delete-dialog"
              visible={deleteCommentId !== null}
              variant="danger"
              title={t('screen.campus.read.delete')}
              body={t('screen.campus.read.deleteCommentBody')}
              confirmLabel={t('screen.campus.read.delete')}
              cancelLabel={t('action.cancel')}
              onCancel={() => setDeleteCommentId(null)}
              onConfirm={() => {
                const id = deleteCommentId;
                setDeleteCommentId(null);
                if (id !== null) actions.comments.deleteComment(id);
              }}
            />
          </ScrollView>
        ) : state === 'loading' ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <LoadingState testID="campus-detail-loading" />
          </View>
        ) : state === 'error' && deleteNotice ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>{deleteNotice}</View>
        ) : state === 'error' ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <ErrorState
              testID="campus-detail-error"
              error={error ?? { kind: 'unknown' }}
              onAction={() => void load()}
            />
          </View>
        ) : (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <EmptyState
              testID="campus-detail-empty"
              kind={error?.kind === 'content' ? 'noResult' : 'broken'}
              title={t('screen.campus.read.unavailable')}
              actionLabel={t('screen.campus.read.backToList')}
              onAction={backToFeed}
            />
          </View>
        )}
      </Screen>
    </>
  );
}

/**
 * 覆盖层的 insets 从 `Screen` 上下文取（S2/S7）：`ActionSheet` / `ReportSheet` 是 `Modal`，
 * 但它们**仍在 Screen 的 React 子树里**，所以能拿到唯一容器算好的值。
 */
function DetailSheetHost({
  menuOpen,
  onCloseMenu,
  onReport,
  deleteAction,
  onEdit,
  editLabel,
  shareAction,
  blockAction,
  reportOpen,
  reportReasons,
  reportReason,
  onReportReason,
  reportDetail,
  onReportDetail,
  reportBusy,
  reportMessage,
  reportAction,
  onSubmitReport,
  onCancelReport,
  reportLabels,
  menuLabels,
}: {
  menuOpen: boolean;
  onCloseMenu: () => void;
  onReport: () => void;
  /** 万能墙作者本人的删除入口；不传（树洞/非作者）时菜单里不出现 */
  onEdit?: () => void;
  editLabel: string;
  deleteAction?: { label: string; onPress: () => void; disabled?: boolean };
  /** 万能墙：分享深链（树洞不传） */
  shareAction?: { label: string; onPress: () => void };
  /** 实名内容且不是自己发的才给（匿名墙不传） */
  blockAction?: { label: string; onPress: () => void };
  reportOpen: boolean;
  reportReasons: readonly { value: string; label: string }[];
  reportReason: string | null;
  onReportReason: (value: string) => void;
  reportDetail: string;
  onReportDetail: (value: string) => void;
  reportBusy: boolean;
  reportMessage?: string;
  reportAction?: { label: string; onPress: () => void };
  onSubmitReport: () => void;
  onCancelReport: () => void;
  reportLabels: { title: string; reason: string; detail: string; submit: string; cancel: string };
  menuLabels: { title: string; report: string; cancel: string };
}): React.ReactElement {
  const insets = useScreenInsets();
  return (
    <>
      <ActionSheet
        testID="campus-detail-menu"
        visible={menuOpen}
        title={menuLabels.title}
        actions={[
          ...(onEdit ? [{ key: 'edit', label: editLabel }] : []),
          ...(deleteAction ? [{ key: 'delete', label: deleteAction.label, disabled: deleteAction.disabled }] : []),
          ...(shareAction ? [{ key: 'share', label: shareAction.label }] : []),
          { key: 'report', label: menuLabels.report },
          ...(blockAction ? [{ key: 'block', label: blockAction.label, danger: true }] : []),
        ]}
        onSelect={(key) => {
          if (key === 'edit') onEdit?.();
          if (key === 'delete') deleteAction?.onPress();
          if (key === 'share') shareAction?.onPress();
          if (key === 'report') onReport();
          if (key === 'block') blockAction?.onPress();
        }}
        onCancel={onCloseMenu}
        cancelLabel={menuLabels.cancel}
        bottomInset={insets.insets.bottom}
      />
      <ReportSheet
        visible={reportOpen}
        reasons={reportReasons}
        reason={reportReason}
        detail={reportDetail}
        onReason={onReportReason}
        onDetail={onReportDetail}
        onSubmit={onSubmitReport}
        onCancel={onCancelReport}
        busy={reportBusy}
        message={reportMessage}
        action={reportAction}
        labels={reportLabels}
        maxDetailLength={1000}
        bottomInset={insets.insets.bottom}
      />
    </>
  );
}

/**
 * 原生 Header 里的图标动作（第 2 层图标：平台原生名，⛔ 不拿 Lucide 冒充系统图标）。
 * ⚠️ Android 侧 Material Symbols 由 `expo-symbols` 用字体渲染，首帧可能是空占位（宽度已定，不会跳版）。
 */
function HeaderIconButton({
  testID,
  label,
  onPress,
  ios,
  android,
}: {
  testID: string;
  label: string;
  onPress: () => void;
  ios: SFSymbol;
  android: AndroidSymbol;
}): React.ReactElement {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{
        minWidth: theme.touchTarget,
        minHeight: theme.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <SymbolView
        name={{ ios, android }}
        size={theme.iconSize('icon_size_default')}
        tintColor={theme.color['icon-primary'].value}
      />
    </Pressable>
  );
}

export { WallFeed } from './WallFeed';
export { TreeholeFeed } from './TreeholeFeed';
export type { Post } from './campusModel';
