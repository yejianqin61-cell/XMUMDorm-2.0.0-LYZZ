/** 信息流里的一格：文字图 + 「匿名」和点赞。匿名是后端写死的，这里没有作者可显示。 */
import * as React from 'react';
import { View } from 'react-native';
import Heart from 'lucide-react-native/icons/heart';

import { Icon } from '@/components/ui/Icon';
import { Pop } from '@/components/ui/Pop';
import { Pressable } from '@/components/ui/Pressable';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { Post } from './campusModel';
import { WallPoster } from './WallPoster';
import { wallPosterPages, wallPosterStyle } from './wallPosterLayout';

export function WallPostCard({ post, width, onOpen, onLike }: {
  post: Post;
  width: number;
  onOpen: () => void;
  onLike: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const posterStyle = React.useMemo(() => wallPosterStyle(post.id, post.poster_style), [post.id, post.poster_style]);
  const pages = React.useMemo(() => wallPosterPages(post.content, posterStyle).pages.length, [post.content, posterStyle]);
  const likes = Math.max(0, post.like_count ?? 0);
  const liked = post.liked === true;
  return (
    <View testID={`wall-card-${post.id}`} style={{ width }}>
      {/* 滑动误触不闪灰（所有者 2026-10-31） */}
      <Pressable testID={`campus-row-${post.id}`} onPress={onOpen} accessibilityRole="button" accessibilityLabel={post.content}
        contentAlign="stretch" feedback="none" style={{ borderRadius: theme.radius('radius_medium'), overflow: 'hidden' }}>
        <WallPoster testID={`wall-poster-${post.id}`} content={post.content} posterStyle={posterStyle} width={width} />
        {pages > 1 ? (
          <View style={{ position: 'absolute', top: theme.space('space_2'), end: theme.space('space_2'), paddingHorizontal: theme.space('space_2'),
            borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['bg-surface'].value }}>
            <Text role="caption">{`1/${pages}`}</Text>
          </View>
        ) : null}
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_1') }}>
        <Text role="caption" colorToken="text-muted">{t('wall.anonymous')}</Text>
        <Pressable testID={`wall-row-${post.id}-like`} onPress={onLike} accessibilityRole="button"
          accessibilityLabel={t('screen.campus.read.likeA11y', { count: likes })} accessibilityState={{ selected: liked }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_1'), minHeight: theme.touchTarget }}>
          <Pop active={liked}><Icon source={Heart} size="body" tint={liked ? 'brand' : 'secondary'} /></Pop>
          <Text role="caption" colorToken={liked ? 'text-brand' : 'text-muted'}>{String(likes)}</Text>
        </Pressable>
      </View>
    </View>
  );
}
