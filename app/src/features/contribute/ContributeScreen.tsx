/** 贡献站（线框 CT-01…03，issue 233）：站内贡献按积分，开发贡献按 GitHub 提交数。 */
import * as React from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Text } from '@/components/ui/Text';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useSession } from '@/features/auth/session';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { getContributeLeaderboard, getDeveloperLeaderboard, getMyContribution } from '../../../../shared/api/contribute';
import { readDevelopers, readLeaderboard, readMine, type Developers, type Leaderboard, type Mine } from './model';

type Range = '30d' | 'all';

export function ContributeScreen(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const [board, setBoard] = React.useState('inside');
  return <Screen testID="screen-contribute" titleKey="contribute.title" bottomMode="own">
    <View style={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_2') }}>
      <SegmentedControl testID="contribute-board" value={board} onChange={setBoard}
        options={[{ value: 'inside', label: t('contribute.inside') }, { value: 'dev', label: t('contribute.dev') }]} />
    </View>
    {board === 'inside' ? <Community /> : <DeveloperBoard />}
  </Screen>;
}

function Community(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  const [range, setRange] = React.useState<Range>('30d');
  const list = useCanteenResource<Leaderboard>(() => getContributeLeaderboard(range), readLeaderboard, [range]);
  return <ScrollView contentContainerStyle={{ paddingBottom: theme.space('space_6') }}>
    {session.isSignedIn ? <MyScore /> : <View style={{ paddingHorizontal: theme.space('space_4') }}>
      <Button testID="contribute-sign-in" variant="secondary" label={t('contribute.signIn')} onPress={() => router.push('/login')} />
    </View>}
    <UnderlineFilter testID="contribute-range" selectedKey={range} onSelect={(key) => setRange(key as Range)}
      options={[{ key: '30d', labelKey: 'contribute.range30' }, { key: 'all', labelKey: 'contribute.rangeAll' }]} />
    {!list.data ? (list.loading ? <LoadingState testID="contribute-loading" /> : <ErrorState testID="contribute-error" error={list.error ?? { kind: 'unknown' }} onAction={list.reload} />)
      : list.data.length === 0 ? <Text role="body" colorToken="text-muted" style={{ padding: theme.space('space_4') }}>{t('contribute.empty')}</Text>
      : list.data.map((row) => <ListItem key={row.userId} testID={`contribute-row-${row.userId}`} title={`${row.rank}. ${row.name}`}
          subtitle={t('contribute.times', { n: row.contributions })} meta={String(row.points)}
          leading={<Avatar size="space_8" uri={row.avatar ?? undefined} />} onPress={() => router.push(`/users/${row.userId}` as never)} />)}
  </ScrollView>;
}

const ACTION_KEYS: Record<string, MessageKey> = {
  post: 'contribute.post', comment: 'contribute.comment', cafeteria_review: 'contribute.review',
  quality_bonus: 'contribute.bonus', post_popular_like: 'contribute.popularLike', post_popular_comment: 'contribute.popularComment',
};

/** 「怎么加分」的入口：只列 App 里有的页面 */
const TODO: readonly { key: MessageKey; href: string }[] = [
  { key: 'contribute.doReview', href: '/canteen' },
  { key: 'contribute.doPost', href: '/publish' },
  { key: 'contribute.doSell', href: '/publish/marketplace' },
  { key: 'contribute.doErrand', href: '/publish/errand' },
];

function MyScore(): React.ReactElement | null {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const mine = useCanteenResource<Mine>(() => getMyContribution(), readMine, []);
  const [open, setOpen] = React.useState(false);
  if (!mine.data) return mine.loading ? <LoadingState testID="contribute-mine-loading" /> : null;
  const data = mine.data;
  const stat = (value: string, label: string) => <View style={{ alignItems: 'center' }}>
    <Text role="headline" emphasis="strong">{value}</Text>
    <Text role="caption" colorToken="text-muted">{label}</Text>
  </View>;
  return <View testID="contribute-mine" style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_3') }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
      {stat(String(data.points30), t('contribute.points30'))}
      {stat(data.rank30 ? `#${data.rank30}` : '—', t('contribute.rank'))}
      {stat(String(data.total), t('contribute.pointsAll'))}
    </View>
    <Button testID="contribute-how" variant="secondary" label={t('contribute.how')} onPress={() => setOpen((value) => !value)} />
    {open ? <View testID="contribute-detail" style={{ gap: theme.space('space_2') }}>
      <Text role="title">{t('contribute.breakdown')}</Text>
      {data.actions.length === 0 ? <Text role="body" colorToken="text-muted">{t('contribute.none')}</Text>
        : data.actions.map((row) => <ListItem key={row.action} title={ACTION_KEYS[row.action] ? t(ACTION_KEYS[row.action]) : row.action}
            meta={t('contribute.row', { c: row.contributions, p: row.points })} />)}
      <Text role="title">{t('contribute.todo')}</Text>
      {TODO.map((entry) => <ListItem key={entry.href} testID={`contribute-do-${entry.href}`} title={t(entry.key)} variant="nav" onPress={() => router.push(entry.href as never)} />)}
    </View> : null}
  </View>;
}

function DeveloperBoard(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const [range, setRange] = React.useState<Range>('all');
  const board = useCanteenResource<Developers>(() => getDeveloperLeaderboard(range), readDevelopers, [range]);
  return <ScrollView contentContainerStyle={{ paddingBottom: theme.space('space_6') }}>
    <Text role="body" colorToken="text-secondary" style={{ paddingHorizontal: theme.space('space_4') }}>{t('contribute.thanks')}</Text>
    <UnderlineFilter testID="contribute-dev-range" selectedKey={range} onSelect={(key) => setRange(key as Range)}
      options={[{ key: 'all', labelKey: 'contribute.rangeTotal' }, { key: '30d', labelKey: 'contribute.range30' }]} />
    {!board.data ? (board.loading ? <LoadingState testID="contribute-dev-loading" /> : <ErrorState testID="contribute-dev-error" error={board.error ?? { kind: 'unknown' }} onAction={board.reload} />)
      : <>
        {board.data.rows.length === 0 ? <Text role="body" colorToken="text-muted" style={{ padding: theme.space('space_4') }}>{t('contribute.empty')}</Text> : null}
        {board.data.rows.map((row) => <ListItem key={row.login} testID={`contribute-dev-${row.login}`} title={`${row.rank}. ${row.login}`}
          meta={t('contribute.commits', { n: row.commits })} leading={<Avatar size="space_8" uri={row.avatar ?? undefined} />} />)}
        {board.data.repoUrl ? <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
          <Button testID="contribute-github" variant="secondary" label={t('contribute.github')} onPress={() => void Linking.openURL(board.data!.repoUrl!)} />
        </View> : null}
      </>}
  </ScrollView>;
}
