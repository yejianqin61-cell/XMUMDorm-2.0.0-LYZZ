/**
 * 他人主页与关注列表（线框 PF-01…03，issue 228）。
 * 只列实名发布的帖子：点评和万能墙是匿名的，不出现在任何人的主页。
 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListItem } from '@/components/ui/ListItem';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { LoadingState } from '@/components/ui/LoadingState';
import { ReportSheet } from '@/components/ui/ReportSheet';
import { Screen, useOptionalScreenInsets } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useSession } from '@/features/auth/session';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { useBlockUser } from '@/features/blocks/useBlockUser';
import { useViewerId } from '@/features/blocks/useViewerId';
import { useReport, type ReportReason } from '@/features/reports/useReport';
import { toToolsError } from '@/features/tools/requestError';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { followUser, getProfile, getUserRelations, unblockUser, unfollowUser } from '../../../../shared/api/users';
import { formatPostTime } from '../../../../shared/utils/formatTime';
import { readPeople, readProfile, type Person, type Profile, type ProfilePost } from './model';

const REASON_KEYS: Record<ReportReason, MessageKey> = {
  spam: 'screen.campus.report.spam', fraud: 'screen.campus.report.fraud', abuse: 'screen.campus.report.abuse',
  nsfw: 'screen.campus.report.nsfw', trolling: 'screen.campus.report.trolling', privacy: 'screen.campus.report.privacy',
  illegal_trade: 'screen.campus.report.illegal_trade', other: 'screen.campus.report.other',
};

/** 分页拉取：主页的帖子与关注列表同一套 */
function usePaged<T>(load: (page: number) => Promise<{ items: readonly T[]; hasMore: boolean }>, key: string) {
  const { pagination, dispatch } = useListPagination({ initial: { hasMore: true } });
  const [items, setItems] = React.useState<readonly T[]>([]);
  const page = React.useRef(0);
  const generation = React.useRef(0);
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const run = React.useCallback(async (mode: 'refresh' | 'append') => {
    const issue = ++generation.current;
    const next = mode === 'refresh' ? 1 : page.current + 1;
    dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
    try {
      const data = await loadRef.current(next);
      if (issue !== generation.current) return;
      page.current = next;
      setItems((current) => (mode === 'refresh' ? data.items : [...current, ...data.items]));
      dispatch({ type: mode === 'refresh' ? 'refresh:success' : 'append:success', hasMore: data.hasMore });
    } catch (error) {
      if (issue === generation.current) dispatch({ type: mode === 'refresh' ? 'refresh:failure' : 'append:failure', error: toToolsError(error) });
    }
  }, [dispatch]);
  React.useEffect(() => { setItems([]); void run('refresh'); }, [run, key]);
  return { items, setItems, pagination, refresh: () => void run('refresh'), append: () => void run('append') };
}

export function UserProfileScreen({ userId }: { userId: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  const viewerId = useViewerId(session.isSignedIn);
  const login = useLoginSheet();
  const insets = useOptionalScreenInsets();
  const id = Number(userId);
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const posts = usePaged<ProfilePost>(async (page) => {
    const data = readProfile(await getProfile(id, { page, pageSize: 20 }));
    if (!data) throw new Error('Invalid profile');
    if (page === 1) setProfile(data);
    return { items: data.list, hasMore: data.hasMore };
  }, userId);

  const block = useBlockUser(id, profile?.name ?? '', posts.refresh);
  const report = useReport(profile ? { id, type: 'user' } : null, session.isSignedIn, session.handleAuthFailure);
  const [reporting, setReporting] = React.useState(false);
  const [reason, setReason] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState('');
  const own = viewerId === id;

  const toggleFollow = async (): Promise<void> => {
    if (!session.isSignedIn) { login.ask('auth.sheet.follow'); return; }
    if (!profile || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = (await (profile.following ? unfollowUser(id) : followUser(id))) as { following?: boolean; follower_count?: number } | null;
      setProfile({ ...profile, following: result?.following ?? !profile.following, followers: result?.follower_count ?? profile.followers });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const unblock = async (): Promise<void> => {
    try { await unblockUser(id); posts.refresh(); } catch { setFailed(true); }
  };

  const count = (value: number, label: string, onPress?: () => void, testID?: string) => <View style={{ alignItems: 'center' }}>
    <Text role="headline" emphasis="strong">{String(value)}</Text>
    {onPress ? <Button testID={testID} variant="link" size="small" label={label} onPress={onPress} /> : <Text role="caption" colorToken="text-muted">{label}</Text>}
  </View>;

  const header = profile ? <View style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    <View style={{ alignItems: 'center', gap: theme.space('space_1') }}>
      <Avatar size="space_8" kind="user" uri={profile.avatar ?? undefined} fallbackText={profile.name} />
      <Text testID="profile-name" role="headline" emphasis="strong">{`${profile.name} · Lv.${profile.level}`}</Text>
      {profile.dormId ? <Text testID="profile-dorm-id" role="caption" colorToken="text-muted">{`ID ${profile.dormId}`}</Text> : null}
      {profile.college || profile.grade ? <Text role="caption" colorToken="text-muted">{[profile.college, profile.grade].filter(Boolean).join(' · ')}</Text> : null}
    </View>
    {failed ? <InlineNotice testID="profile-failed" tone="warning" message={t('users.failed')} /> : null}
    {profile.blocked ? <View testID="profile-blocked" style={{ gap: theme.space('space_2') }}>
      <Text role="body">{t('users.blocked')}</Text>
      <Button testID="profile-unblock" variant="secondary" label={t('users.unblock')} onPress={() => void unblock()} />
    </View> : <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
        {count(profile.posts, t('users.posts'))}
        {count(profile.followers, t('users.followers'), () => router.push(`/users/${id}/relations?tab=followers` as never), 'profile-followers')}
        {count(profile.followingCount, t('users.following'), () => router.push(`/users/${id}/relations?tab=following` as never), 'profile-following')}
      </View>
      {own ? null : <>
        <Button testID="profile-follow" fullWidth loading={busy} variant={profile.following ? 'secondary' : 'primary'}
          label={t(profile.following ? 'users.followed' : 'users.follow')} onPress={() => void toggleFollow()} />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: theme.space('space_2') }}>
          {session.isSignedIn ? <Button testID="profile-block" variant="link" size="small" label={t('me.block.action')} onPress={block.ask} /> : null}
          <Button testID="profile-report" variant="link" size="small" label={t('screen.campus.read.report')}
            onPress={() => (session.isSignedIn ? setReporting(true) : router.push('/login'))} />
        </View>
      </>}
    </>}
  </View> : null;

  return <Screen testID="screen-user" titleKey="users.title" bottomMode="own">
    {profile === null ? (posts.pagination.refresh === 'error'
      ? <ErrorState testID="profile-error" error={posts.pagination.error ?? { kind: 'unknown' }} onAction={posts.refresh} />
      : <LoadingState testID="profile-loading" />) :
      <ListScreen<ProfilePost> testID="profile-posts" data={profile.blocked ? [] : posts.items} keyExtractor={(post) => String(post.id)}
        listHeader={header} scrollFallback pagination={posts.pagination}
        onRefresh={posts.refresh} onEndReached={posts.append} onRetryAppend={posts.append}
        labels={{ retryLabel: t('action.retry'), endLabel: t('screen.list.end'),
          empty: { kind: 'noResult', title: t(profile.blocked ? 'users.blocked' : 'users.noPosts'), actionLabel: t('action.refresh'), onAction: posts.refresh } }}
        renderItem={(post) => <ListItem testID={`profile-post-${post.id}`} variant="nav" title={post.content || t('users.imagePost')}
          subtitle={[post.createdAt ? formatPostTime(post.createdAt, { locale }) : '', t('users.postMeta', { likes: post.likes, comments: post.comments })].filter(Boolean).join(' · ')}
          onPress={() => router.push(`/campus/${post.id}` as never)} />} />}
    {block.dialog}
    {login.sheet}
    <ReportSheet maxDetailLength={1000} visible={reporting && report.state !== 'success'} bottomInset={insets?.insets.bottom}
      reasons={(Object.keys(REASON_KEYS) as ReportReason[]).map((value) => ({ value, label: t(REASON_KEYS[value]) }))}
      reason={reason} detail={detail} onReason={setReason} onDetail={setDetail} busy={report.state === 'sending'}
      onSubmit={() => { if (reason) void report.submit(reason as ReportReason, detail); }} onCancel={() => setReporting(false)}
      message={['failed', 'denied', 'invalid', 'login'].includes(report.state) ? t('screen.campus.report.failed') : undefined}
      labels={{ title: t('screen.campus.read.report'), reason: t('screen.campus.report.reason'), detail: t('screen.campus.report.detail'), submit: t('screen.campus.read.report'), cancel: t('action.cancel') }} />
  </Screen>;
}

export function UserRelationsScreen({ userId, tab }: { userId: string; tab: string }): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const session = useSession();
  const viewerId = useViewerId(session.isSignedIn);
  const login = useLoginSheet();
  const [relation, setRelation] = React.useState<'followers' | 'following'>(tab === 'following' ? 'following' : 'followers');
  const list = usePaged<Person>(async (page) => {
    const data = readPeople(await getUserRelations(Number(userId), relation, { page }));
    if (!data) throw new Error('Invalid relations');
    return { items: data.people, hasMore: data.hasMore };
  }, `${userId}:${relation}`);

  const toggle = async (person: Person): Promise<void> => {
    if (!session.isSignedIn) { login.ask('auth.sheet.follow'); return; }
    try {
      await (person.following ? unfollowUser(person.id) : followUser(person.id));
      list.setItems((current) => current.map((item) => (item.id === person.id ? { ...item, following: !person.following } : item)));
    } catch {
      list.refresh();
    }
  };

  return <Screen testID="screen-relations" titleKey="users.title" bottomMode="own">
    <UnderlineFilter testID="relations-tab" selectedKey={relation} onSelect={(key) => setRelation(key as 'followers' | 'following')}
      options={[{ key: 'followers', labelKey: 'users.followers' }, { key: 'following', labelKey: 'users.following' }]} />
    <ListScreen<Person> testID="relations-list" data={list.items} keyExtractor={(person) => String(person.id)} pagination={list.pagination}
      onRefresh={list.refresh} onEndReached={list.append} onRetryAppend={list.append}
      labels={{ retryLabel: t('action.retry'), endLabel: t('screen.list.end'),
        empty: { kind: 'noResult', title: t('users.nobody'), actionLabel: t('action.refresh'), onAction: list.refresh } }}
      renderItem={(person) => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <ListItem testID={`relation-${person.id}`} title={person.name} subtitle={`@${person.username}`}
            leading={<Avatar size="space_8" kind="user" uri={person.avatar ?? undefined} fallbackText={person.name} />}
            onPress={() => router.push(`/users/${person.id}` as never)} />
        </View>
        {viewerId === person.id ? null : <Button testID={`relation-follow-${person.id}`} size="small" variant={person.following ? 'secondary' : 'primary'}
          label={t(person.following ? 'users.followed' : 'users.follow')} onPress={() => void toggle(person)} />}
      </View>} />
    {login.sheet}
  </Screen>;
}
