/**
 * 校园快讯（issue 232）：只读列表与详情。内容由管理员在网页后台审核发布。
 */
import * as React from 'react';
import Newspaper from 'lucide-react-native/icons/newspaper';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { MarkdownReader } from '@/components/ui/MarkdownReader';
import { Surface } from '@/components/ui/Surface';
import { ErrorState } from '@/components/ui/ErrorState';
import { FeatureScreen } from '@/components/ui/FeatureScreen';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { LoadingState } from '@/components/ui/LoadingState';
import { Text } from '@/components/ui/Text';
import { TopTabStrip } from '@/components/ui/TopTabStrip';
import { useTheme } from '@/design-system/theme';
import type { SecondaryTabDefinition } from '@/features/navigation/secondaryTabs';
import { useI18n, type MessageKey } from '@/i18n';
import { formatWhen } from '@/shared/time';
import type { AppError } from '@/i18n/errors';
import { toAppError } from '@/i18n/toAppError';
import { getCampusNews, listCampusNews } from '../../../../shared/api/campusNews';
import { getUploadUrl } from '../../../../shared/api/config';

type News = { id: string; title: string; content: string; category: string; publishedAt?: string; createdAt?: string; images?: { id: string; url: string }[] };

const CATEGORY_KEYS: Record<string, MessageKey> = {
  competition: 'news.competition',
  lecture: 'news.lecture',
  'campus-life': 'news.campusLife',
};
const TABS: SecondaryTabDefinition[] = [
  { key: 'all', labelKey: 'news.all' },
  ...Object.entries(CATEGORY_KEYS).map(([key, labelKey]) => ({ key, labelKey })),
];

const whenOf = (news: News, locale: 'zh' | 'en') => formatWhen(news.publishedAt || news.createdAt, locale);

/** 邮件原文当纯文字排版：转义 Markdown 记号，只把网址变成可点链接。 */
export function newsMarkdown(content: string): string {
  return content
    .split(/(https?:\/\/[^\s<>()[\]"']+)/g)
    .map((part, index) => (index % 2 ? `[${part}](${part})` : part.replace(/([\\`*_#>+\-|~[\]])/g, '\\$1')))
    .join('');
}

function Tag({ category }: { category: string }): React.ReactElement | null {
  const { t } = useI18n();
  return CATEGORY_KEYS[category] ? <Badge text={t(CATEGORY_KEYS[category])} tone="neutral" /> : null;
}

export function NewsListScreen(): React.ReactElement {
  const [category, setCategory] = React.useState('all');
  return (
    <FeatureScreen titleKey="news.title" showMailbox={false} testID="news-screen">
      <TopTabStrip testID="news-tabs" tabs={TABS} selectedKey={category} onSelect={setCategory} />
      <NewsList key={category} category={category} />
    </FeatureScreen>
  );
}

function NewsList({ category }: { category: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [rows, setRows] = React.useState<readonly News[]>([]);
  const { pagination, dispatch } = useListPagination({ scope: { primaryTab: 'square', secondaryTab: `news-${category}` }, initial: { hasMore: true } });
  const state = React.useRef({ page: 0, rows: [] as readonly News[], hasMore: true, busy: false });

  const load = React.useCallback(async (mode: 'refresh' | 'append') => {
    if (state.current.busy || (mode === 'append' && !state.current.hasMore)) return;
    state.current.busy = true;
    const page = mode === 'refresh' ? 1 : state.current.page + 1;
    dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
    try {
      const data = (await listCampusNews({ page, ...(category === 'all' ? {} : { category }) })) as { items?: News[]; total?: number };
      if (!Array.isArray(data?.items)) throw { kind: 'content' };
      const merged = new Map((mode === 'refresh' ? [] : state.current.rows).map(row => [row.id, row]));
      for (const row of data.items) merged.set(row.id, row);
      const next = Array.from(merged.values());
      const hasMore = data.items.length > 0 && next.length < Number(data.total);
      state.current = { page, rows: next, hasMore, busy: false };
      setRows(next);
      dispatch({ type: mode === 'refresh' ? 'refresh:success' : 'append:success', hasMore });
    } catch (error) {
      state.current.busy = false;
      dispatch({ type: mode === 'refresh' ? 'refresh:failure' : 'append:failure', error: toAppError(error) });
    }
  }, [category, dispatch]);

  React.useEffect(() => { void load('refresh'); }, [load]);

  const refresh = () => void load('refresh');
  return (
    <ListScreen testID="news-list" data={rows} keyExtractor={row => row.id} pagination={pagination}
      onRefresh={refresh} onEndReached={() => void load('append')} onRetryRefresh={refresh} onRetryAppend={() => void load('append')}
      labels={{ retryLabel: t('action.retry'), endLabel: t('screen.list.end'),
        empty: { kind: 'firstRun', icon: Newspaper, title: t('news.empty') } }}
      renderItem={row => (
        <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
          <Card testID={`news-row-${row.id}`} variant="interactive" padding="space_4" accessibilityLabel={row.title} onPress={() => router.push(`/news/${row.id}` as never)}>
            <View style={{ gap: theme.space('space_2') }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
                <Tag category={row.category} />
                <Text role="caption" colorToken="text-muted">{whenOf(row, locale)}</Text>
              </View>
              <Text role="body" emphasis="strong" colorToken="text-primary" numberOfLines={2}>{row.title}</Text>
              <Text role="caption" colorToken="text-secondary" numberOfLines={2}>{row.content.replace(/\s+/g, ' ')}</Text>
            </View>
          </Card>
        </View>
      )} />
  );
}

export function NewsDetailScreen({ newsId }: { newsId: string }): React.ReactElement {
  const { locale } = useI18n();
  const router = useRouter();
  const theme = useTheme();
  const [news, setNews] = React.useState<News | null>(null);
  const [error, setError] = React.useState<AppError | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      if (!/^[1-9]\d*$/.test(newsId)) throw { kind: 'content' };
      const data = (await getCampusNews(newsId)) as News;
      if (typeof data?.title !== 'string' || typeof data.content !== 'string') throw { kind: 'content' };
      setNews(data);
    } catch (failure) { setError(toAppError(failure)); }
  }, [newsId]);
  React.useEffect(() => { void load(); }, [load]);

  const retry = () => {
    if (error?.kind === 'signin') router.push('/login' as never);
    else if (error?.kind === 'content') router.replace('/news' as never);
    else void load();
  };

  return (
    <FeatureScreen titleKey="news.title" showMailbox={false} testID="news-detail">
      {error ? <ErrorState testID="news-detail-error" error={error} onAction={retry} />
        : !news ? <LoadingState testID="news-detail-loading" />
          : (
            <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
              <Surface testID="news-paper" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_3') }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
                  <Tag category={news.category} />
                  <Text role="caption" colorToken="text-muted">{whenOf(news, locale)}</Text>
                </View>
                <Text role="headline" emphasis="strong">{news.title}</Text>
                {(news.images ?? []).map(image => (
                  <Image key={image.id} source={{ uri: getUploadUrl(image.url) }} contentFit="contain" accessibilityLabel={news.title}
                    style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: theme.radius('radius_large') }} />
                ))}
                <MarkdownReader testID="news-body" content={newsMarkdown(news.content)}
                  onLinkPress={(url: string) => { void WebBrowser.openBrowserAsync(url); return false; }} />
              </Surface>
            </ScrollView>
          )}
    </FeatureScreen>
  );
}
