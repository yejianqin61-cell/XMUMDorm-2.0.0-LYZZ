/** 社团列表顶部的「近期活动」横滑区（线框 CL-01）。拉不到或没有未结束的活动就整块不显示。 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { listClubActivities } from '../../../../shared/api/clubs';
import { formatPostTime } from '../../../../shared/utils/formatTime';

type RecentActivity = { id: number; title: string; clubName: string; time: string | null };

export function readRecentActivities(value: unknown): readonly RecentActivity[] {
  const list = (value as { list?: unknown } | null)?.list;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const row = item as Record<string, unknown>;
    if (!Number.isSafeInteger(row.id) || typeof row.title !== 'string' || row.status === 'ended') return [];
    return [{
      id: row.id as number,
      title: row.title,
      clubName: typeof row.clubName === 'string' ? row.clubName : '',
      time: typeof row.time === 'string' ? row.time : null,
    }];
  });
}

export function RecentClubActivities({ refreshKey }: { refreshKey: number }): React.ReactElement | null {
  const router = useRouter();
  const theme = useTheme();
  const { t, locale } = useI18n();
  const [items, setItems] = React.useState<readonly RecentActivity[]>([]);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await listClubActivities({ page: 1, pageSize: 20 });
        if (active) setItems(readRecentActivities(data));
      } catch {
        // 辅助区块：失败时保留上一次内容，下面的社团列表自己会报错
      }
    })();
    return () => { active = false; };
  }, [refreshKey]);

  if (items.length === 0) return null;

  return (
    <View testID="club-recent" style={{ gap: theme.space('space_2'), paddingVertical: theme.space('space_3') }}>
      <View style={{ paddingHorizontal: theme.space('space_4') }}>
        <Text role="headline" emphasis="strong">{t('clubs.recent')}</Text>
      </View>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_3') }}
      >
        {items.map((item) => (
          <Card
            key={item.id}
            testID={`club-recent-${item.id}`}
            variant="interactive"
            accessibilityLabel={`${item.title} ${item.clubName}`}
            onPress={() => router.push(`/clubs/activity/${item.id}` as never)}
            style={{ width: theme.space('space_8') * 4 }}
          >
            <Text numberOfLines={2}>{item.title}</Text>
            <Text role="caption" numberOfLines={1}>{item.clubName}</Text>
            {item.time ? <Text role="caption" numberOfLines={1}>{formatPostTime(item.time, { absolute: true, locale })}</Text> : null}
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}
