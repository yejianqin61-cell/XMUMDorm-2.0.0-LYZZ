/** 「我的发布」里的一条帖子：整卡点进详情（删除等操作在详情页）。 */
import * as React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Heart from 'lucide-react-native/icons/heart';
import MessageCircle from 'lucide-react-native/icons/message-circle';

import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { formatDay } from './formatDay';
import { postExcerpt, type MyPostRow } from './posts';

export function MyPostCard({ post, onPress }: { post: MyPostRow; onPress: () => void }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const text = postExcerpt(post.excerpt, t('me.posts.noText'), 140);
  const metric = (source: typeof Heart, value: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_1') }}>
      <Icon source={source} size="inline" tint="secondary" />
      <Text role="caption" colorToken="text-secondary">{String(value)}</Text>
    </View>
  );
  return (
    <Card testID={`me-post-${post.id}`} variant="interactive" padding="space_4" onPress={onPress}
      accessibilityLabel={`${text}，${t('me.posts.meta', { likes: post.likeCount, comments: post.commentCount })}`}>
      <View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
        <View style={{ flex: 1 }}>
          <Text role="body" colorToken="text-primary" numberOfLines={3}>{text}</Text>
        </View>
        {post.imageUri ? (
          <Image source={{ uri: post.imageUri }} contentFit="cover" accessible={false}
            style={{ width: theme.space('space_12'), height: theme.space('space_12'), borderRadius: theme.radius('radius_medium') }} />
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_4'), marginTop: theme.space('space_2') }}>
        <View style={{ flex: 1 }}>
          <Text role="caption" colorToken="text-muted">{post.createdAt ? formatDay(post.createdAt) : ''}</Text>
        </View>
        {metric(Heart, post.likeCount)}
        {metric(MessageCircle, post.commentCount)}
      </View>
    </Card>
  );
}
