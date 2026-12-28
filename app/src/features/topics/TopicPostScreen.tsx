/** 热搜里的一条讨论：正文、图片、点赞、评论、举报、屏蔽。 */
import * as React from 'react';
import { useRouter } from 'expo-router';

import { MediaCarousel } from '@/components/ui/MediaCarousel';
import { ReportSheet } from '@/components/ui/ReportSheet';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/Toast';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { useSession } from '@/features/auth/session';
import { useBlockUser } from '@/features/blocks/useBlockUser';
import { useViewerId } from '@/features/blocks/useViewerId';
import { useClubComments } from '@/features/clubs/useClubComments';
import { useReport, type ReportReason } from '@/features/reports/useReport';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { useI18n, type MessageKey } from '@/i18n';
import { DetailScreen } from '@/proto/P3';
import { formatWhen } from '@/shared/time';
import { getTrendingPostDetail, likeTrendingPost } from '../../../../shared/api/square';
import { readTopicPost } from './model';

const REASONS: Record<ReportReason, MessageKey> = {
  spam: 'screen.campus.report.spam', fraud: 'screen.campus.report.fraud', abuse: 'screen.campus.report.abuse', nsfw: 'screen.campus.report.nsfw',
  trolling: 'screen.campus.report.trolling', privacy: 'screen.campus.report.privacy', illegal_trade: 'screen.campus.report.illegal_trade', other: 'screen.campus.report.other',
};

export function TopicPostScreen({ postId }: { postId: number }): React.ReactElement {
  const { t, locale } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const login = useLoginSheet();
  const detail = useCanteenResource(() => getTrendingPostDetail(postId), readTopicPost, [postId, session.isSignedIn]);
  const post = detail.data;
  const comments = useClubComments('topic', postId);
  const [like, setLike] = React.useState<{ liked: boolean; count: number } | null>(null);
  const liking = React.useRef(false);
  React.useEffect(() => { setLike(post ? { liked: post.user_liked === true, count: post.like_count ?? 0 } : null); }, [post]);

  const back = () => (router.canGoBack() ? router.back() : router.replace((post?.topicId ? `/topics/${post.topicId}` : '/topics') as never));
  const viewerId = useViewerId(session.isSignedIn);
  const authorId = post?.author?.id;
  const block = useBlockUser(authorId, post?.author?.nickname ?? '', back);

  const [reporting, setReporting] = React.useState(false);
  const [reason, setReason] = React.useState<string | null>(null);
  const [reportDetail, setReportDetail] = React.useState('');
  const report = useReport(post ? { id: post.id, type: 'trending_post' } : null, session.isSignedIn, session.handleAuthFailure);
  React.useEffect(() => {
    if (report.state !== 'success') return;
    setReporting(false);
    toast.show({ message: t('screen.campus.report.success'), tone: 'success' });
  }, [report.state, t, toast]);

  const toggleLike = async (): Promise<void> => {
    if (!session.isSignedIn) { login.ask('auth.sheet.like'); return; }
    if (!like || liking.current) return;
    liking.current = true;
    const before = like;
    setLike({ liked: !before.liked, count: Math.max(0, before.count + (before.liked ? -1 : 1)) });
    try {
      const result = await likeTrendingPost(postId) as { liked?: unknown; like_count?: unknown } | null;
      if (typeof result?.liked !== 'boolean') throw new Error('Invalid like response');
      setLike({ liked: result.liked, count: Number(result.like_count) || 0 });
    } catch (error) {
      setLike(before);
      await session.handleAuthFailure(error);
      toast.show({ message: t('screen.campus.write.likeFailed'), tone: 'danger' });
    } finally {
      liking.current = false;
    }
  };

  const images = (post?.images ?? []).flatMap((image) => (typeof image?.url === 'string' && image.url ? [image.url] : []));
  return (
    <DetailScreen testID="topic-post" title={post?.author?.nickname ?? t('topics.post')} author={{ kind: 'named', name: post?.author?.nickname ?? '' }} headingHidden
      state={detail.loading && !post ? 'loading' : post ? 'content' : detail.error?.kind === 'offline' || detail.error?.kind === 'timeout' ? 'error' : 'empty'}
      error={detail.error} onRetry={detail.reload}
      empty={{ kind: 'noResult', title: t('topics.gone'), actionLabel: t('action.back'), onAction: back }}
      onBack={back} onToggleLike={() => void toggleLike()} onReport={() => setReporting(true)}
      {...(authorId && viewerId && authorId !== viewerId ? { onBlock: { label: t('me.block.action'), onPress: block.ask } } : {})}
      interactions={{ liked: like?.liked ?? false, likeCount: like?.count ?? 0, commentCount: comments.comments.nodes.length }}
      body={<>
        {login.sheet}
        {block.dialog}
        <Text role="label" emphasis="strong">{post?.author?.nickname ?? ''}</Text>
        <Text role="caption" colorToken="text-muted">{formatWhen(post?.created_at, locale)}</Text>
        <Text testID="topic-post-content" role="body">{post?.content ?? ''}</Text>
        {images.length > 0 ? <MediaCarousel testID="topic-post-images" uris={images} zoomable pageLabel={(index, total) => `${index}/${total}`} /> : null}
        <ReportSheet maxDetailLength={1000} visible={reporting} reasons={(Object.keys(REASONS) as ReportReason[]).map((value) => ({ value, label: t(REASONS[value]) }))}
          reason={reason} detail={reportDetail} onReason={setReason} onDetail={setReportDetail} busy={report.state === 'sending'}
          onSubmit={() => { if (reason) void report.submit(reason as ReportReason, reportDetail); }} onCancel={() => setReporting(false)}
          message={['failed', 'denied', 'invalid'].includes(report.state) ? t('screen.campus.report.failed') : report.state === 'login' ? t('screen.campus.write.login') : undefined}
          action={report.state === 'login' ? { label: t('auth.login'), onPress: () => { setReporting(false); router.push('/login'); } } : undefined}
          labels={{ title: t('screen.campus.read.report'), reason: t('screen.campus.report.reason'), detail: t('screen.campus.report.detail'), submit: t('screen.campus.read.report'), cancel: t('action.cancel') }} />
      </>}
      footer={comments.body} comments={comments.comments}
      labels={{
        back: t('action.back'), like: t('square.guides.like'), favorite: t('action.save'), comment: t('square.guides.comments'), report: t('screen.campus.read.report'),
        countPlaceholder: '—', anonymous: t('screen.campus.read.anonymous'),
        comments: { anonymous: t('screen.campus.read.anonymous'), deleteLabel: t('square.guides.delete'), replyLabel: t('square.guides.reply'),
          likeLabel: t('square.guides.like'), moreReplies: (count: number) => String(count), collapse: t('square.guides.collapse') },
        commentsEnd: t('screen.list.end'), commentsRetry: t('action.retry'),
      }} />
  );
}
