/** 社团首页（线框 2026-12-26 ①）：我的社团一排 + 动态 / 活动 / 全部社团 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Users from 'lucide-react-native/icons/users';

import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FeatureScreen } from '@/components/ui/FeatureScreen';
import { ListItem } from '@/components/ui/ListItem';
import { ListScreen } from '@/components/ui/ListScreen';
import { Pressable } from '@/components/ui/Pressable';
import { SearchField } from '@/components/ui/SearchField';
import { Text } from '@/components/ui/Text';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { useSession } from '@/features/auth/session';
import { formatWhen } from '@/shared/time';
import { getClubFeed, listClubActivities, listClubs, listMyClubs } from '../../../../shared/api/clubs';
import { ActivityCard, PostCard } from './cards';
import { activityCards, CLUB_CATEGORIES, feedItems, readClubPage, readPage, type ClubCategory, type ClubFeedItem } from './model';
import { CATEGORY_LABELS } from './shared';
import { usePaged } from './usePaged';

type Tab = 'feed' | 'activities' | 'all';
type Mine = { id: number; name: string; avatar: string | null };

/** 加入的排前面，再接只关注的；同一个社团只出现一次 */
export function readMine(value: unknown): Mine[] {
  const data = (value ?? {}) as { list?: unknown; followed?: unknown };
  const rows = [...(Array.isArray(data.list) ? data.list : []), ...(Array.isArray(data.followed) ? data.followed : [])];
  const seen = new Map<number, Mine>();
  for (const item of rows) {
    const row = item as Record<string, unknown>;
    if (!Number.isSafeInteger(row.id) || typeof row.name !== 'string' || seen.has(row.id as number)) continue;
    seen.set(row.id as number, { id: row.id as number, name: row.name, avatar: typeof row.avatar === 'string' ? row.avatar : null });
  }
  return [...seen.values()];
}

function MyStrip(): React.ReactElement | null {
  const router = useRouter();
  const theme = useTheme();
  const { t } = useI18n();
  const [mine, setMine] = React.useState<readonly Mine[]>([]);
  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = readMine(await listMyClubs({ include: 'followed' }));
        if (active) setMine(data);
      } catch {
        // 辅助区块：拉不到就不显示，下面的列表自己会报错
      }
    })();
    return () => { active = false; };
  }, []);
  return (
    <View style={{ gap: theme.space('space_1') }}>
      {mine.length > 0 ? (
        <ScrollView testID="club-mine" horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_3') }}>
          {mine.map((club) => (
            <Pressable key={club.id} testID={`club-mine-${club.id}`} accessibilityRole="button" accessibilityLabel={club.name} onPress={() => router.push(`/clubs/${club.id}` as never)}>
              <View style={{ alignItems: 'center', gap: theme.space('space_1'), width: theme.space('space_12') + theme.space('space_4') }}>
                <Avatar kind="club" size="space_12" uri={club.avatar} fallbackText={club.name} />
                <Text role="caption" numberOfLines={1}>{club.name}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <View style={{ alignItems: 'flex-end', paddingHorizontal: theme.space('space_4') }}>
        <Button testID="club-my-entry" variant="link" size="small" label={t('clubs.my')} onPress={() => router.push('/clubs/me' as never)} />
      </View>
    </View>
  );
}

function useListLabels(emptyTitle: string) {
  const { t } = useI18n();
  return { retryLabel: t('action.retry'), endLabel: t('screen.list.end'), empty: { kind: 'firstRun' as const, icon: Users, title: emptyTitle } };
}

function FeedTab(): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const keyOf = (item: ClubFeedItem): string => `${item.type}-${item.id}`;
  const feed = usePaged<ClubFeedItem>(async (page) => readPage(await getClubFeed({ page, pageSize: 10 }), feedItems), keyOf);
  React.useEffect(() => { feed.refresh(); }, [feed.refresh]);
  return (
    <ListScreen
      testID="club-feed"
      data={feed.rows}
      keyExtractor={keyOf}
      pagination={feed.pagination}
      onRefresh={feed.refresh}
      onEndReached={feed.append}
      onRetryRefresh={feed.refresh}
      onRetryAppend={feed.append}
      labels={useListLabels(t('clubs.feedEmpty'))}
      renderItem={(item) => (
        <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
          {item.type === 'activity'
            ? <ActivityCard testID={`club-feed-activity-${item.id}`} activity={item} />
            : <PostCard testID={`club-feed-post-${item.id}`} post={item} />}
        </View>
      )}
    />
  );
}

function ActivitiesTab(): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const list = usePaged(async (page) => readPage(await listClubActivities({ page, pageSize: 20 }), activityCards));
  React.useEffect(() => { list.refresh(); }, [list.refresh]);
  return (
    <ListScreen
      testID="club-activities"
      data={list.rows}
      keyExtractor={(row) => String(row.id)}
      pagination={list.pagination}
      onRefresh={list.refresh}
      onEndReached={list.append}
      onRetryRefresh={list.refresh}
      onRetryAppend={list.append}
      labels={useListLabels(t('clubs.activitiesEmpty'))}
      renderItem={(activity) => (
        <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
          <ActivityCard testID={`club-activity-card-${activity.id}`} activity={activity} />
        </View>
      )}
    />
  );
}

function AllTab(): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { t, locale } = useI18n();
  const [input, setInput] = React.useState('');
  const [filter, setFilter] = React.useState<{ q: string; category: ClubCategory | null }>({ q: '', category: null });
  const list = usePaged(async (page) => readClubPage(await listClubs({
    page,
    pageSize: 20,
    ...(filter.q ? { q: filter.q } : {}),
    ...(filter.category ? { category: filter.category } : {}),
  })));
  React.useEffect(() => { list.refresh(); }, [list.refresh, filter]);
  const search = (q: string): void => setFilter((current) => (current.q === q ? current : { ...current, q }));
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_2') }}>
        <SearchField
          testID="club-search"
          value={input}
          onChangeText={(next) => { setInput(next); if (next === '') search(''); }}
          onSubmit={() => search(input.trim())}
          placeholder={t('clubs.search.placeholder')}
        />
      </View>
      <UnderlineFilter
        testID="club-filter"
        tone="light"
        options={[{ key: 'all', labelKey: 'action.all' }, ...CLUB_CATEGORIES.map((key) => ({ key, labelKey: CATEGORY_LABELS[key] }))]}
        selectedKey={filter.category ?? 'all'}
        onSelect={(key) => setFilter((current) => {
          const category = CLUB_CATEGORIES.includes(key as ClubCategory) ? (key as ClubCategory) : null;
          return current.category === category ? current : { ...current, category };
        })}
      />
      <ListScreen
        testID="club-list"
        data={list.rows}
        keyExtractor={(row) => String(row.id)}
        pagination={list.pagination}
        onRefresh={list.refresh}
        onEndReached={list.append}
        onRetryRefresh={list.refresh}
        onRetryAppend={list.append}
        labels={useListLabels(t('clubs.empty'))}
        renderItem={(club) => (
          <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
            <Card padding="space_2">
              <ListItem
                testID={`club-list-row-${club.id}`}
                title={club.name}
                subtitle={club.description.trim() || undefined}
                meta={[
                  t('clubs.followers', { n: club.followers }),
                  club.lastActiveAt ? t('clubs.lastActive', { time: formatWhen(club.lastActiveAt, locale) }) : null,
                ].filter(Boolean).join(' · ')}
                leading={<Avatar kind="club" size="space_12" uri={club.avatar} fallbackText={club.name} />}
                variant="nav"
                onPress={() => router.push(`/clubs/${club.id}` as never)}
              />
            </Card>
          </View>
        )}
      />
    </View>
  );
}

export function ClubDiscoveryScreen({ embedded = false, initialTab = 'feed' }: { embedded?: boolean; initialTab?: Tab } = {}): React.ReactElement {
  const { isSignedIn } = useSession();
  const [tab, setTab] = React.useState<Tab>(initialTab);
  return (
    <FeatureScreen embedded={embedded} titleKey="clubs.title" showMailbox={false} testID="clubs-screen">
      {isSignedIn ? <MyStrip /> : null}
      <UnderlineFilter
        testID="club-home-tabs"
        options={[
          { key: 'feed', labelKey: 'clubs.posts' },
          { key: 'activities', labelKey: 'clubs.activities' },
          { key: 'all', labelKey: 'clubs.allClubs' },
        ]}
        selectedKey={tab}
        onSelect={(key) => setTab(key as Tab)}
      />
      <View style={{ flex: 1 }}>
        {tab === 'feed' ? <FeedTab /> : tab === 'activities' ? <ActivitiesTab /> : <AllTab />}
      </View>
    </FeatureScreen>
  );
}
