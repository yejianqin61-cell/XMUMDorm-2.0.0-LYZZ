/** 社团的两种卡片（线框 2026-12-26）：活动 = 日期块 + 名称；动态 = 社团头像 + 正文 + 图 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import Heart from 'lucide-react-native/icons/heart';

import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { MediaGrid } from '@/components/ui/MediaGrid';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { dayAndMonth, formatWhen } from '@/shared/time';
import type { ClubActivityCard, ClubPostCard } from './model';

export const STATUS_LABELS: Record<'upcoming' | 'ongoing' | 'ended', MessageKey> = {
  upcoming: 'clubs.status.upcoming',
  ongoing: 'clubs.status.ongoing',
  ended: 'clubs.status.ended',
};

export function ActivityCard({ activity, testID }: { activity: ClubActivityCard; testID: string }): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { t, locale } = useI18n();
  const date = dayAndMonth(activity.time, locale);
  const detail = [
    activity.clubName,
    activity.time ? formatWhen(activity.time, locale, { clock: true }) : '',
    activity.location,
  ].filter(Boolean).join(' · ');
  return (
    <Card testID={testID} variant="interactive" accessibilityLabel={`${activity.title} ${detail}`} onPress={() => router.push(`/clubs/activity/${activity.id}` as never)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
        <View style={{ width: theme.space('space_12'), paddingVertical: theme.space('space_2'), alignItems: 'center', borderRadius: theme.radius('radius_medium'), backgroundColor: theme.color['bg-brand-soft'].value }}>
          <Text role="headline" emphasis="strong" colorToken="text-brand">{date?.day ?? '—'}</Text>
          {date ? <Text role="caption" colorToken="text-brand">{date.month}</Text> : null}
        </View>
        <View style={{ flex: 1, gap: theme.space('space_1') }}>
          <Text role="body" emphasis="strong" numberOfLines={2}>{activity.title}</Text>
          {detail ? <Text role="caption" colorToken="text-muted" numberOfLines={2}>{detail}</Text> : null}
        </View>
        {activity.status ? <Text role="caption" colorToken={activity.status === 'ended' ? 'text-muted' : 'text-success'}>{t(STATUS_LABELS[activity.status])}</Text> : null}
      </View>
    </Card>
  );
}

export function PostCard({ post, testID }: { post: ClubPostCard; testID: string }): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { locale } = useI18n();
  return (
    <Card testID={testID} variant="interactive" accessibilityLabel={[post.clubName, post.title || post.content].filter(Boolean).join(' ')} onPress={() => router.push(`/clubs/post/${post.id}` as never)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        <Avatar kind="club" size="space_8" uri={post.clubAvatar} fallbackText={post.clubName} />
        <View style={{ flex: 1 }}><Text role="label" emphasis="strong" numberOfLines={1}>{post.clubName}</Text></View>
        {post.createdAt ? <Text role="caption" colorToken="text-muted">{formatWhen(post.createdAt, locale)}</Text> : null}
      </View>
      {post.title && !post.content.startsWith(post.title) ? <Text role="body" emphasis="strong" numberOfLines={2}>{post.title}</Text> : null}
      {post.content ? <Text role="body" numberOfLines={4}>{post.content}</Text> : null}
      {post.images.length > 0 ? <MediaGrid uris={post.images.slice(0, 3)} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_1') }}>
        <Icon source={Heart} size="body" tint="secondary" />
        <Text role="caption" colorToken="text-muted">{String(post.likes)}</Text>
      </View>
    </Card>
  );
}
