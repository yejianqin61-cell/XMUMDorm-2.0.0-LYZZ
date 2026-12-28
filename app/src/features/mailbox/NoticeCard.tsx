/** 信箱里的一张通知卡：对方说了什么是主体，原帖缩成一行灰条。 */
import * as React from 'react';
import { View } from 'react-native';
import Bell from 'lucide-react-native/icons/bell';
import Calendar from 'lucide-react-native/icons/calendar';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import Heart from 'lucide-react-native/icons/heart';
import Megaphone from 'lucide-react-native/icons/megaphone';
import MessageSquare from 'lucide-react-native/icons/message-square';
import Newspaper from 'lucide-react-native/icons/newspaper';
import Users from 'lucide-react-native/icons/users';

import { Card } from '@/components/ui/Card';
import { Icon, type IconComponent, type IconTint } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import type { DarkColorTokenName } from '@/design-system/tokens';
import { useI18n } from '@/i18n';
import { formatWhen } from '@/shared/time';
import { moduleLabelKey, type NoticeGroup, type NoticeKind } from './feed';
import { resolveTarget } from './targets';

type Look = { icon: IconComponent; tint: IconTint; fill: DarkColorTokenName };

const SOCIAL: Look = { icon: MessageSquare, tint: 'brand', fill: 'bg-brand-soft' };
const NOTICE: Look = { icon: Megaphone, tint: 'primary', fill: 'bg-accent-soft' };
const LOOKS: Partial<Record<NoticeKind, Look>> = {
  like: { icon: Heart, tint: 'danger', fill: 'bg-danger-soft' },
  follow: { icon: Users, tint: 'brand', fill: 'bg-brand-soft' },
  match: { icon: Heart, tint: 'danger', fill: 'bg-danger-soft' },
  comment: SOCIAL,
  reply: SOCIAL,
  want: SOCIAL,
  chat: SOCIAL,
  news: { icon: Newspaper, tint: 'brand', fill: 'bg-brand-soft' },
  activity: { icon: Calendar, tint: 'primary', fill: 'bg-accent-soft' },
  deadline: { icon: Calendar, tint: 'primary', fill: 'bg-accent-soft' },
  registered: { icon: CircleCheck, tint: 'success', fill: 'bg-success-soft' },
  errand: { icon: CircleCheck, tint: 'success', fill: 'bg-success-soft' },
  shop: { icon: Bell, tint: 'primary', fill: 'bg-accent-soft' },
  shopNew: { icon: Bell, tint: 'primary', fill: 'bg-accent-soft' },
  announcement: NOTICE,
  ban: NOTICE,
  other: { icon: Bell, tint: 'primary', fill: 'bg-sunken' },
};

/** 合并卡里最多列出几条评论 */
const QUOTED = 2;

export function NoticeCard({ group, onPress }: { group: NoticeGroup; onPress: () => void }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const { kind, rows } = group;
  const row = rows[0];
  const count = rows.length;
  const look = LOOKS[kind] ?? SOCIAL;
  const openable = resolveTarget(row.target).kind === 'route';
  // 商家的新订单要到网页后台处理，不是「内容不可查看」
  const gone = !openable && row.target.type !== 'unknown' && kind !== 'shopNew';

  const name = row.fromName ?? t(kind === 'follow' || kind === 'errand' || kind === 'want' ? 'mailbox.somebody' : 'mailbox.someone');
  const many = count > 1 && (kind === 'like' || kind === 'comment' || kind === 'reply');
  let title = many
    ? t(`mailbox.notice.${kind as 'like' | 'comment' | 'reply'}Many`, { n: count })
    : t(`mailbox.notice.${kind}`, { name });
  if (kind === 'announcement' && row.headline) title = `${title} · ${row.headline}`;

  const social = kind === 'like' || kind === 'comment' || kind === 'reply' || kind === 'want' || kind === 'follow';
  const said = rows.map((item) => item.content).filter((text): text is string => !!text);
  const subject = row.replyExcerpt ?? row.title ?? row.sourceExcerpt ?? null;

  let body: string | null = null;
  if (kind === 'comment' || kind === 'reply') {
    body = many ? said.slice(0, QUOTED).map((text) => `「${text}」`).join('\n') || null : said[0] ?? null;
  } else if (!social) {
    body = said[0] ?? row.title ?? null;
  }

  const module = moduleLabelKey(row.module);
  const quote = gone
    ? t('mailbox.targetUnavailable')
    : social && subject
      ? [module ? t(module) : null, subject].filter(Boolean).join(' · ')
      : null;

  const unread = rows.some((item) => !item.isRead);

  return (
    <Card testID={`notification-${row.id}`} variant="interactive" padding="space_3" onPress={onPress}
      accessibilityLabel={[title, body, quote].filter(Boolean).join(' ')}>
      <View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
        <View style={{ width: theme.space('space_8'), height: theme.space('space_8'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color[look.fill].value, alignItems: 'center', justifyContent: 'center' }}>
          <Icon source={look.icon} size="body" tint={look.tint} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: theme.space('space_1') }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
            <Text role="label" emphasis="strong" colorToken="text-primary" numberOfLines={1} style={{ flex: 1 }}>{title}</Text>
            <Text role="caption" colorToken="text-muted">{formatWhen(row.createdAt, locale)}</Text>
          </View>
          {body ? <Text role="body" colorToken="text-primary" numberOfLines={many ? QUOTED : 2}>{body}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
            {quote ? (
              <View style={{ flex: 1, backgroundColor: theme.color['bg-sunken'].value, borderRadius: theme.radius('radius_small'), paddingHorizontal: theme.space('space_2'), paddingVertical: theme.space('space_1') }}>
                <Text role="caption" colorToken="text-secondary" numberOfLines={1}>{quote}</Text>
              </View>
            ) : <View style={{ flex: 1 }} />}
            {unread ? <View testID={`notification-${row.id}-unread`} style={{ width: theme.space('space_2'), height: theme.space('space_2'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['action-accent'].value }} /> : null}
          </View>
        </View>
      </View>
    </Card>
  );
}
