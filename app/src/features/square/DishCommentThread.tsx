import * as React from 'react';
import { View } from 'react-native';
import { groupComments, visibleReplies, canReplyTo, type CommentNode } from '@/components/ui/CommentThread';
import { CommentItem } from '@/components/ui/CommentItem';
import { Pressable } from '@/components/ui/Pressable';
import { MediaGrid } from '@/components/ui/MediaGrid';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { getUploadUrl } from '../../../../shared/api/config';
import { formatPostTime } from '../../../../shared/utils/formatTime';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ratingTierLabelKey, type CanteenComment } from './canteen';
import { TranslateToggle } from '../translate/TranslateToggle';

/** 五个评级档位用不同颜色的小标签：夯爆了黄、顶级绿、人上人蓝、NPC 灰、拉完了红 */
const TIER_TONE: Record<string, BadgeTone> = { 夯爆了: 'accent', 顶级: 'success', 人上人: 'brand', NPC: 'neutral', 拉完了: 'danger' };

/** Domain composition adds rating and media around the shared thread primitives. */
/** 没有评论时列表里的占位项 */
export const NO_THREAD: readonly CanteenComment[] = [];

/** 把平铺的评论分成一组组（根评论在前，回复跟着）；父评论还没加载到的回复单独成组 */
export function threadsOf(comments: readonly CanteenComment[]): readonly (readonly CanteenComment[])[] {
  const groups = new Map<number, CanteenComment[]>();
  for (const comment of comments) {
    const key = comment.parentId ?? comment.id;
    const group = groups.get(key);
    if (!group) groups.set(key, [comment]);
    else if (comment.parentId === null) group.unshift(comment);
    else group.push(comment);
  }
  return [...groups.values()];
}

export function DishCommentThread({ comments, onReply, isSignedIn = false }: { comments: readonly CanteenComment[]; onReply?: (id: number) => void; isSignedIn?: boolean }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set());
  const byId = new Map(comments.map((comment) => [String(comment.id), comment]));
  const nodes: readonly CommentNode[] = comments.map((comment) => ({ id: String(comment.id), parentId: comment.parentId === null ? null : String(comment.parentId), depth: comment.parentId === null ? 0 : 1,
    author: comment.isMerchantReply ? { kind: 'named', name: comment.authorNickname ?? t('canteen.merchant'), avatarUri: comment.authorAvatar, levelLabel: t('canteen.merchant') } : { kind: 'anonymous' },
    content: comment.content, createdAtLabel: comment.createdAt ? formatPostTime(comment.createdAt, { locale }) : '' }));
  const labels = { anonymous: t('canteen.anonymous'), deleteLabel: t('screen.campus.read.delete'), replyLabel: t('screen.campus.read.reply'), likeLabel: t('screen.campus.read.like') };
  const render = (node: CommentNode): React.ReactElement => {
    const comment = byId.get(node.id)!;
    const tier = ratingTierLabelKey(comment.rating);
    // An orphan retains its original parent id even when groupComments presents it as a group root.
    const depth = comment.parentId === null ? 0 : 1;
    return <Surface key={node.id} testID={`dish-comment-${node.id}`} rounded="radius_medium" bordered="subtle" padding="space_3">
      {tier ? <View style={{ flexDirection: 'row' }}><View testID={`dish-comment-${node.id}-tier`}><Badge text={t(tier)} tone={TIER_TONE[String(comment.rating)] ?? 'neutral'} /></View></View> : null}
      <CommentItem author={node.author} content={node.content} createdAtLabel={node.createdAtLabel} depth={depth} labels={labels}
        contentAccessory={<TranslateToggle kind="review" id={comment.id} text={comment.content} isSignedIn={isSignedIn} testID={`dish-comment-${node.id}-translate`} />}
        onReply={onReply && canReplyTo(depth) ? () => onReply(comment.id) : undefined} />
      {comment.images.length > 0 ? <MediaGrid testID={`dish-comment-${node.id}-images`} uris={comment.images.map(getUploadUrl)} alt={comment.images.map(() => comment.content)} /> : null}
    </Surface>;
  };
  return <View testID="dish-comments" style={{ gap: theme.space('space_3') }}>
    {groupComments(nodes).map((group) => {
      const isExpanded = expanded.has(group.root.id);
      const shown = visibleReplies(group.replies, isExpanded);
      return <View key={group.root.id} style={{ gap: theme.space('space_2') }}>
        {render(group.root)}
        {shown.length ? <View style={{ paddingLeft: theme.space('space_4'), gap: theme.space('space_2') }}>{shown.map(render)}</View> : null}
        {group.replies.length > shown.length || isExpanded ? <Pressable testID={`dish-comment-${group.root.id}-toggle`} accessibilityLabel={t(isExpanded ? 'screen.campus.read.collapse' : 'canteen.loadMore')}
          onPress={() => setExpanded((previous) => { const next = new Set(previous); if (next.has(group.root.id)) next.delete(group.root.id); else next.add(group.root.id); return next; })}
          style={{ minHeight: theme.touchTarget, justifyContent: 'center' }}><Text role="caption" colorToken="text-brand">{t(isExpanded ? 'screen.campus.read.collapse' : 'canteen.loadMore')}</Text></Pressable> : null}
      </View>;
    })}
  </View>;
}
