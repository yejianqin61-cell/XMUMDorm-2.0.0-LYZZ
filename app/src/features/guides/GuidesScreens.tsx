import { FeatureScreen } from '@/components/ui/FeatureScreen';
import BookOpen from 'lucide-react-native/icons/book-open';
import { toAppError } from '@/i18n/toAppError';
import * as React from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { useTheme } from '@/design-system/theme';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { useRouter } from 'expo-router';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { Card } from '@/components/ui/Card';
import { Surface } from '@/components/ui/Surface';
import { formatWhen } from '@/shared/time';
import { SearchField } from '@/components/ui/SearchField';
import { TopTabStrip } from '@/components/ui/TopTabStrip';
import { MarkdownReader, extractToc } from '@/components/ui/MarkdownReader';
import { DetailScreen } from '@/proto/P3';
import { useGuideActions } from './useGuideActions';
import { useI18n, type MessageKey } from '@/i18n';
import type { SecondaryTabDefinition } from '@/features/navigation/secondaryTabs';
import { getQueryClient } from '@/shared/queryClient';
import { QK } from '../../../../shared/query/queryKeys';
import type { AppError } from '@/i18n/errors';
import { getHandbookTabs, listHandbookArticles, getHandbookArticleDetail } from '../../../../shared/api/handbook';

type Article = { id: number; published_at?: string | null; tab?: string; stats?: { views?: number }; title: string; summary?: string; cover?: string | null; content?: string; contentType?: string; externalUrl?: string; authorInfo?: { nickname?: string; username?: string }; viewer?: { liked?: boolean }; liked?: boolean; likes_count?: number; comment_count?: number };
function asArticle(value: unknown): Article {
 if (!value || typeof value !== 'object') throw { kind: 'content' };
 const row = value as Article;
 if (!Number.isSafeInteger(row.id) || row.id <= 0 || typeof row.title !== 'string') throw { kind: 'content' };
 return row;
}
const errorFor = (error: unknown): AppError => toAppError(error);

type ListSnapshot = { rows: readonly Article[]; page: number; hasMore: boolean };
type GuideTab = { slug: string; nameZh: string; nameEn: string };
const guidesKey = (q?: string, tab = 'all') => QK.handbookArticles({ pageSize: 10, ...(q ? {q} : {}), ...(tab === 'all' ? {} : {tab}) });
const guidesScope = { primaryTab: 'square', secondaryTab: 'guides' };

function readGuideTabs(value: unknown): GuideTab[] {
 if (!Array.isArray(value)) throw new Error('Invalid handbook tabs');
 return value.map(row => {
  if (!row || typeof row !== 'object') throw new Error('Invalid handbook tab');
  const tab = row as {slug?: unknown;name_zh?: unknown;name_en?: unknown};
  const slug = typeof tab.slug === 'string' ? tab.slug.trim() : '';
  const nameZh = typeof tab.name_zh === 'string' ? tab.name_zh.trim() : '';
  const nameEn = typeof tab.name_en === 'string' ? tab.name_en.trim() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/i.test(slug) || (!nameZh && !nameEn)) throw new Error('Invalid handbook tab');
  return {slug,nameZh,nameEn};
 });
}

/** 数据放入既有 QueryClient；位置和游标仍由公共列表仓库维护。 */
export function GuidesListScreen({ embedded = false }: { embedded?: boolean } = {}): React.ReactElement {
 const { t,locale } = useI18n();
 const theme = useTheme();
 const router = useRouter();
 const client = getQueryClient();
 const [query, setQuery] = React.useState('');
 const [appliedQuery, setAppliedQuery] = React.useState<string | undefined>();
 const [tabs,setTabs]=React.useState<GuideTab[]>([]);
 const [selectedTab,setSelectedTab]=React.useState('all');
 const key = React.useMemo(() => guidesKey(appliedQuery,selectedTab), [appliedQuery,selectedTab]);
 const initial = React.useRef(client.getQueryData<ListSnapshot>(key));
 const snapshot = React.useRef<ListSnapshot>(initial.current ?? { rows: [], page: 0, hasMore: true });
 const [rows, setRows] = React.useState<readonly Article[]>(snapshot.current.rows);
 const [revision, setRevision] = React.useState(0);
 const { pagination, dispatch, restoredScrollOffset, persistScrollOffset, setCursor } = useListPagination({
  scope: guidesScope, initial: { hasMore: snapshot.current.hasMore },
 });
 const generation = React.useRef(0);
 const pending = React.useRef<'refresh' | 'append' | null>(null);
 const load = React.useCallback(async (mode: 'refresh' | 'append') => {
  if (pending.current === 'refresh' || (mode === 'append' && (pending.current || !snapshot.current.hasMore))) return;
  const request = ++generation.current;
  const page = mode === 'refresh' ? 1 : snapshot.current.page + 1;
  pending.current = mode;
  dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
  try {
   const payload = await listHandbookArticles({ page, pageSize: 10, ...(selectedTab==='all'?{}:{tab:selectedTab}), ...(appliedQuery ? {q:appliedQuery} : {}) });
   if (request !== generation.current) return;
   if (!Array.isArray(payload?.list) || typeof payload.hasMore !== 'boolean') throw { kind: 'content' };
   const incoming = payload.list.map(asArticle);
   const merged = new Map<number, Article>();
   for (const row of mode === 'refresh' ? [] : snapshot.current.rows) merged.set(row.id, row);
   for (const row of incoming) merged.set(row.id, row);
   const next = { rows: Array.from(merged.values()), page, hasMore: payload.hasMore };
   snapshot.current = next;
   client.setQueryData(key, next);
   setRows(next.rows);
   setCursor(String(page));
   if (mode === 'refresh') {
    persistScrollOffset(0);
    setRevision(value => value + 1);
   }
   dispatch({ type: mode === 'refresh' ? 'refresh:success' : 'append:success', hasMore: next.hasMore });
  } catch (error) {
   if (request === generation.current) dispatch({
    type: mode === 'refresh' ? 'refresh:failure' : 'append:failure', error: errorFor(error),
   });
  } finally { if (request === generation.current) pending.current = null; }
 }, [client, dispatch, persistScrollOffset, setCursor, key, appliedQuery, selectedTab]);
 const previousQuery = React.useRef(`${selectedTab}\u0000${appliedQuery??''}`);
 React.useEffect(() => {
  const identity=`${selectedTab}\u0000${appliedQuery??''}`;
  if (previousQuery.current === identity) return;
  previousQuery.current = identity;
  const cached = client.getQueryData<ListSnapshot>(key);
  snapshot.current = cached ?? { rows: [], page: 0, hasMore: true };
  setRows(snapshot.current.rows);
  setRevision(value => value + 1);
  void load('refresh');
 }, [selectedTab, appliedQuery, client, key, load]);
 React.useEffect(() => {
  if (!initial.current) void load('refresh');
  return () => { generation.current++; pending.current = null; };
 }, [load]);
 const refresh = () => void load('refresh');
 const append = () => void load('append');
 React.useEffect(()=>{let active=true;void getHandbookTabs().then(readGuideTabs).then(data=>{if(active)setTabs(data);}).catch(()=>{if(active)setTabs([]);});return()=>{active=false;};},[]);
 React.useEffect(()=>{if(selectedTab!=='all'&&!tabs.some(tab=>tab.slug===selectedTab))setSelectedTab('all');},[selectedTab,tabs]);
 const navigationTabs=React.useMemo<SecondaryTabDefinition[]>(()=>tabs.length===0?[]:[
  {key:'all',labelKey:'square.guides.all' as MessageKey},
  // 后端 tabs 里自带 slug=all 的「全部」，与我们前置的 all 重复会让 React key 冲突
  ...tabs.filter(tab=>tab.slug!=='all').map(tab=>({key:tab.slug,label:locale==='zh'?(tab.nameZh||tab.nameEn):(tab.nameEn||tab.nameZh)})),
 ],[tabs,locale]);
 const tabName = (slug?: string) => { const tab = tabs.find(item => item.slug === slug); return tab ? (locale === 'zh' ? tab.nameZh || tab.nameEn : tab.nameEn || tab.nameZh) : ''; };
 return <FeatureScreen embedded={embedded} titleKey="square.guides.title" showMailbox={false} testID="guides-screen">
  <View style={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_2') }}>
   <SearchField testID="guides-search-field" appearance="full" placeholder={t('square.guides.search')} value={query} onChangeText={setQuery} onSubmit={() => setAppliedQuery(query.trim() || undefined)} />
  </View>
  <TopTabStrip testID="guides-tabs" tabs={navigationTabs} selectedKey={selectedTab} onSelect={setSelectedTab}/>
  {rows.length > 0 && pagination.errorScope === 'refresh' ?
   <Button label={t('square.guides.refreshFailed')} onPress={refresh} /> : null}
  <ListScreen key={revision} testID="guides-list" data={rows} keyExtractor={row => String(row.id)} pagination={pagination}
   restoredScrollOffset={revision === 0 && initial.current ? restoredScrollOffset : 0}
   onScrollOffset={persistScrollOffset}
   onRefresh={refresh} onEndReached={append} onRetryRefresh={refresh} onRetryAppend={append}
   labels={{ retryLabel: t('action.retry'), endLabel: t('screen.list.end'),
    empty: { kind: 'firstRun', icon: BookOpen, title: t('square.guides.empty') } }}
   renderItem={row => <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
    <Card testID={`guide-row-${row.id}`} variant="interactive" padding="space_4" accessibilityLabel={row.title} onPress={() => router.push(`/guides/${row.id}` as never)}>
     <View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
      <View style={{ flex: 1, gap: theme.space('space_1') }}>
       <Text role="body" emphasis="strong" colorToken="text-primary" numberOfLines={2}>{row.title}</Text>
       {row.summary ? <Text role="caption" colorToken="text-secondary" numberOfLines={2}>{row.summary}</Text> : null}
       <Text role="caption" colorToken="text-muted">{[tabName(row.tab), formatWhen(row.published_at, locale), row.contentType === 'external_link' ? t('square.guides.external') : ''].filter(Boolean).join(' · ')}</Text>
      </View>
      {row.cover ? <Image testID={`guide-cover-${row.id}`} source={{ uri: row.cover }} contentFit="cover" accessibilityLabel={row.title}
       style={{ width: theme.space('space_12'), height: theme.space('space_12'), borderRadius: theme.radius('radius_medium') }} /> : null}
     </View>
    </Card>
   </View>} />
 </FeatureScreen>;
}

export function GuideDetailScreen({ articleId }: { articleId: string }): React.ReactElement {
 const { t } = useI18n(); const router = useRouter(); const theme = useTheme();
 const [article, setArticle] = React.useState<Article | null>(null);
 const [error, setError] = React.useState<AppError | null>(null);
 const [loading, setLoading] = React.useState(true);
 const [linkIssue, setLinkIssue] = React.useState<{ url: string; retry: boolean } | null>(null);
 const opening = React.useRef(false);
 const actions = useGuideActions(article);
 const [tocOpen, setTocOpen] = React.useState(false);
 const { locale } = useI18n();
 const toc = React.useMemo(() => article?.contentType === 'markdown' ? extractToc(article.content ?? '') : [], [article]);
 const generation = React.useRef(0);
 const load = React.useCallback(async () => {
  const request = ++generation.current;
  setArticle(null); setError(null); setLinkIssue(null); setLoading(true);
  try {
   if (!/^[1-9]\d*$/.test(articleId) || !Number.isSafeInteger(Number(articleId))) throw { kind: 'content' };
   const row = asArticle(await getHandbookArticleDetail(Number(articleId)));
   if (row.id !== Number(articleId)) throw { kind: 'content' };
   if (row.contentType !== 'markdown' && row.contentType !== 'external_link') throw { kind: 'content' };
   if (row.contentType === 'markdown' && typeof row.content !== 'string') throw { kind: 'content' };
   if (request === generation.current) setArticle(row);
  } catch (failure) { if (request === generation.current) setError(errorFor(failure)); }
  finally { if (request === generation.current) setLoading(false); }
 }, [articleId]);
 React.useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
 const openExternal = async (url: string) => {
  if (opening.current) return;
  try {
   const target = new URL(url);
   if (!['https:', 'http:'].includes(target.protocol)) throw new Error('unsupported');
  } catch { setLinkIssue({ url, retry: false }); return; }
  opening.current = true;
  const request = generation.current;
  try {
   // 应用内浏览器（issue 178）：读完返回还在这篇指南上
   await WebBrowser.openBrowserAsync(url);
   if (request === generation.current) setLinkIssue(null);
  } catch {
   if (request === generation.current) setLinkIssue({ url, retry: true });
  } finally { opening.current = false; }
 };
 // The installed Markdown library opens the URL itself when the callback returns true.
 // Return false after handling it here to suppress that second, unchecked open.
 const onLinkPress = (url: string) => { void openExternal(url); return false; };
 const back = () => router.canGoBack() ? router.back() : router.replace('/guides' as never);
 return <DetailScreen testID="guide-detail" title={article?.title ?? t('square.guides.title')}
  author={article?.authorInfo ? { kind: 'named', name: article.authorInfo.nickname || article.authorInfo.username || t('square.guides.author') } : { kind: 'anonymous' }}
  interactions={actions.interactions} footer={article ? actions.footer : undefined} onToggleLike={actions.onToggleLike} comments={article ? actions.comments : undefined} onBack={back} onRetry={() => error?.kind === 'unknown' || error?.kind === 'content' ? back() : void load()} error={error}
  state={loading ? 'loading' : error ? 'error' : article ? 'content' : 'empty'}
  body={<Surface testID="guide-paper" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_3') }}>
   {article ? <Text role="caption" colorToken="text-muted">{[formatWhen(article.published_at, locale), typeof article.stats?.views === 'number' ? t('square.guides.views', { n: article.stats.views }) : ''].filter(Boolean).join(' · ')}</Text> : null}
   {article?.cover ? <Image testID="guide-detail-cover" source={{ uri: article.cover }} contentFit="cover" accessibilityLabel={article.title}
    style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: theme.radius('radius_large') }} /> : null}
   {linkIssue ? <View>
    <Text role="body">{t(linkIssue.retry ? 'square.guides.linkFailed' : 'square.guides.linkBlocked')}</Text>
    {linkIssue.retry ? <Button label={t('square.guides.linkRetry')} onPress={() => void openExternal(linkIssue.url)} /> : null}
   </View> : null}
   {article?.contentType === 'markdown' ? <>
    {toc.length > 0 ? <Button testID="guide-toc-toggle" variant="secondary" size="small" label={t(tocOpen ? 'square.guides.tocHide' : 'square.guides.tocShow', { n: toc.length })} onPress={() => setTocOpen(open => !open)} /> : null}
    <MarkdownReader testID="guide-markdown" content={article.content ?? ''} toc={tocOpen ? toc : undefined} onLinkPress={onLinkPress} />
   </> : <Button testID="guide-original" label={t('square.guides.original')} onPress={() => void openExternal(article?.externalUrl ?? '')} />}
   {article ? actions.body : null}
  </Surface>}
  labels={{ back: t('action.back'), like: t('square.guides.like'), favorite: t('action.save'), comment: t('square.guides.comments'), report: t('square.guides.more'), countPlaceholder: '—', anonymous: t('square.guides.author'),
   comments: { anonymous: t('square.guides.author'), deleteLabel: t('square.guides.delete'), replyLabel: t('square.guides.reply'), likeLabel: t('square.guides.like'), moreReplies: n => String(n), collapse: t('square.guides.collapse') }, commentsEnd: t('square.guides.end'), commentsRetry: t('action.retry') }} />;
}
