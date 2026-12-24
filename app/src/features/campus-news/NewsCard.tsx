/** 广场「今日」里的快讯卡：直接露出最新两条。取不到就只留标题行（入口仍在）。 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { readTokenSync, subscribeToken } from '@/features/auth/tokenStore';
import { listCampusNews } from '../../../../shared/api/campusNews';
import { formatPostTime } from '../../../../shared/utils/formatTime';

type Item = { id: string; title: string; publishedAt?: string; createdAt?: string };

export function NewsCard(): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const router = useRouter();
  const [items, setItems] = React.useState<readonly Item[]>([]);

  // 快讯要登录才能读：会话恢复完成后再取一次（冷启动时令牌可能还没就位）
  const [token, setToken] = React.useState(() => readTokenSync());
  React.useEffect(() => subscribeToken(setToken), []);

  React.useEffect(() => {
    let alive = true;
    if (token === null) { setItems([]); return; }
    void (async () => {
      try {
        const data = (await listCampusNews({ page: 1 })) as { items?: Item[] } | null;
        if (alive && Array.isArray(data?.items)) setItems(data.items.slice(0, 2));
      } catch { /* 取不到：只留标题行 */ }
    })();
    return () => { alive = false; };
  }, [token]);

  return (
    <Surface testID="today-news" rounded="radius_large" style={{ paddingVertical: theme.space('space_2') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_4') }}>
        <Text role="headline" emphasis="strong" colorToken="text-primary">{t('news.title')}</Text>
        <Button testID="square-news-entry" label={t('news.more')} variant="link" size="small" onPress={() => router.push('/news' as never)} />
      </View>
      {items.map(item => (
        <ListItem key={item.id} testID={`today-news-${item.id}`} title={item.title}
          subtitle={formatPostTime(item.publishedAt || item.createdAt || '', { locale })}
          onPress={() => router.push(`/news/${item.id}` as never)} />
      ))}
    </Surface>
  );
}
