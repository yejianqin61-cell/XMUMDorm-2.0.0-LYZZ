/** 热搜榜单与话题页。 */
import * as React from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import MessageCircle from 'lucide-react-native/icons/message-circle';

import { Button } from '@/components/ui/Button';
import { Divider } from '@/components/ui/Divider';
import { IconButton } from '@/components/ui/IconButton';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/design-system/theme';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { useSession } from '@/features/auth/session';
import { TreeholePostRow } from '@/features/campus/TreeholePostRow';
import { toTreeholePostViewModel } from '@/features/campus/treeholePostViewModel';
import { toToolsError } from '@/features/tools/requestError';
import { useI18n } from '@/i18n';
import { tapFeedback } from '@/shared/haptics';
import { formatWhen } from '@/shared/time';
import { getTrendingPosts, getTrendingTopicDetail, getTrendingTopics, likeTrendingPost } from '../../../../shared/api/square';
import { readTopic, readTopicPage, readTopics, type Topic, type TopicPost } from './model';
import { TopicRow } from './TopicRow';

const PAGE_SIZE = 10;

export function TopicListScreen(): React.ReactElement {
  const { t } = useI18n();
  const [topics, setTopics] = React.useState<readonly Topic[]>([]);
  const { pagination, dispatch } = useListPagination({ scope: { primaryTab: 'square', secondaryTab: 'topics' } });
  const load = React.useCallback(async () => {
    dispatch({ type: 'refresh:start' });
    try {
      const data = readTopics(await getTrendingTopics());
      if (!data) throw new Error('Invalid topics');
      setTopics(data);
      dispatch({ type: 'refresh:success', hasMore: false });
    } catch (error) {
      dispatch({ type: 'refresh:failure', error: toToolsError(error) });
    }
  }, [dispatch]);
  React.useEffect(() => { void load(); }, [load]);
  return (
    <Screen testID="screen-topics" titleKey="topics.title" bottomMode="own">
      <ListScreen testID="topics-list" data={topics} keyExtractor={(topic) => String(topic.id)} pagination={pagination}
        onRefresh={() => void load()} onRetryRefresh={() => void load()} onEndReached={() => {}}
        labels={{ empty: { kind: 'firstRun', icon: MessageCircle, title: t('topics.empty') }, errorActionLabel: t('action.retry'), endLabel: t('screen.list.end') }}
        renderItem={(topic, index) => <TopicRow topic={topic} rank={index + 1} />} />
    </Screen>
  );
}

export function TopicScreen({ topicId }: { topicId: number }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const login = useLoginSheet();
  const [topic, setTopic] = React.useState<Topic | null>(null);
  const [posts, setPosts] = React.useState<readonly TopicPost[]>([]);
  const page = React.useRef(1);
  const generation = React.useRef(0);
  const liking = React.useRef(new Set<number>());
  const { pagination, dispatch } = useListPagination({ scope: { primaryTab: 'square', secondaryTab: `topic-${topicId}` } });

  const load = React.useCallback(async (mode: 'refresh' | 'append') => {
    const issue = ++generation.current;
    const next = mode === 'append' ? page.current + 1 : 1;
    dispatch({ type: `${mode}:start` });
    try {
      const [detail, raw] = await Promise.all([
        mode === 'refresh' ? getTrendingTopicDetail(topicId).then(readTopic) : null,
        getTrendingPosts(topicId, { page: next, pageSize: PAGE_SIZE }),
      ]);
      const data = readTopicPage(raw);
      if (issue !== generation.current) return;
      if (!data || (mode === 'refresh' && !detail)) throw { kind: 'content' };
      if (detail) setTopic(detail);
      page.current = next;
      setPosts((current) => {
        const merged = new Map((mode === 'append' ? current : []).map((post) => [post.id, post]));
        for (const post of data.list) merged.set(post.id, post);
        return [...merged.values()];
      });
      dispatch({ type: `${mode}:success`, hasMore: data.hasMore });
    } catch (error) {
      if (issue === generation.current) dispatch({ type: `${mode}:failure`, error: toToolsError(error) });
    }
  }, [dispatch, topicId]);

  // 发完讨论或看完详情回来，列表和计数都要是新的
  useFocusEffect(React.useCallback(() => { void load('refresh'); }, [load]));

  const like = async (post: TopicPost): Promise<void> => {
    if (!session.isSignedIn) { login.ask('auth.sheet.like'); return; }
    if (liking.current.has(post.id)) return;
    liking.current.add(post.id);
    const patch = (liked: boolean, count: number) => setPosts((current) => current.map((row) => (row.id === post.id ? { ...row, user_liked: liked, like_count: count } : row)));
    const before = { liked: post.user_liked === true, count: post.like_count ?? 0 };
    patch(!before.liked, Math.max(0, before.count + (before.liked ? -1 : 1)));
    try {
      const result = await likeTrendingPost(post.id) as { liked?: unknown; like_count?: unknown } | null;
      if (typeof result?.liked !== 'boolean') throw new Error('Invalid like response');
      if (result.liked) tapFeedback();
      patch(result.liked, Number(result.like_count) || 0);
    } catch (error) {
      patch(before.liked, before.count);
      await session.handleAuthFailure(error);
      toast.show({ message: t('screen.campus.write.likeFailed'), tone: 'danger' });
    } finally {
      liking.current.delete(post.id);
    }
  };

  const join = () => {
    if (session.isSignedIn) router.push(`/topics/${topicId}/new` as never);
    else login.ask('auth.sheet.publish', () => router.push(`/topics/${topicId}/new` as never));
  };

  return (
    <Screen testID="screen-topic" bottomMode="own"
      header={<View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.space('space_2') }}>
        <IconButton testID="topic-back" Icon={ArrowLeft} accessibilityLabel={t('action.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/topics' as never))} />
        <View style={{ flex: 1 }}><Text role="headline" emphasis="strong" numberOfLines={2}>{topic?.title ?? ''}</Text></View>
      </View>}
      footer={<View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
        <Button testID="topic-join" fullWidth label={t('topics.join')} disabled={topic === null} onPress={join} />
      </View>}>
      {login.sheet}
      <ListScreen testID="topic-posts" data={posts} keyExtractor={(post) => String(post.id)} pagination={pagination}
        onRefresh={() => void load('refresh')} onRetryRefresh={() => void load('refresh')}
        onEndReached={() => void load('append')} onRetryAppend={() => void load('append')}
        itemSeparator={Divider as never}
        labels={{ empty: { kind: 'firstRun', icon: MessageCircle, title: t('topics.noPosts') }, errorActionLabel: t('action.retry'), retryLabel: t('action.retry'), endLabel: t('screen.list.end') }}
        listHeader={topic ? <View style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_1') }}>
          {topic.description ? <Text role="body" colorToken="text-secondary">{topic.description}</Text> : null}
          <Text testID="topic-count" role="caption" colorToken="text-muted">{t('topics.countFull', { n: topic.postCount })}</Text>
        </View> : undefined}
        renderItem={(post) => <TreeholePostRow post={toTreeholePostViewModel(post)} timeLabel={formatWhen(post.created_at, locale)}
          liked={post.user_liked === true} likeCount={post.like_count ?? 0} commentCount={post.comment_count ?? 0}
          onOpen={() => router.push(`/topics/post/${post.id}` as never)} onLike={() => void like(post)} />} />
    </Screen>
  );
}
