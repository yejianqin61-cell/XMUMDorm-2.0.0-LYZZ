/** 社团主页（线框 2026-12-26 ②③⑤）：头部 + 活动 / 动态 / 关于；管理员右下发布 */
import * as React from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import Plus from 'lucide-react-native/icons/plus';

import { ActionSheet } from '@/components/ui/ActionSheet';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Fab } from '@/components/ui/Fab';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { resumeIfOff } from '@/features/auth/resumeIfOff';
import { useSession } from '@/features/auth/session';
import { getClubProfile, toggleClubFollow } from '../../../../shared/api/clubs';
import { ActivityCard, PostCard } from './cards';
import { activityCards, postCards, readClubProfile, type ClubProfile } from './model';
import { appError, asPositiveId, CATEGORY_LABELS, ClubActionNotice } from './shared';
import { useClubFollow } from './useClubFollow';

type Tab = 'activities' | 'posts' | 'about';

export function instagramUrl(handle: string): string {
  return /^https?:\/\//.test(handle) ? handle : `https://instagram.com/${encodeURIComponent(handle.replace(/^@/, ''))}`;
}

function About({ profile }: { profile: ClubProfile }): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { t } = useI18n();
  const [copied, setCopied] = React.useState<string | null>(null);
  const { joinInfo, members, basicInfo } = profile;
  const copy = (key: string, value: string): void => { void Clipboard.setStringAsync(value).then(() => setCopied(key)); };
  const link = /^https?:\/\//.test(joinInfo.signupLink) ? joinInfo.signupLink : '';
  const hasJoin = Boolean(joinInfo.contactText || joinInfo.signupLink || joinInfo.ig || joinInfo.xhs);
  return (
    <View style={{ gap: theme.space('space_3') }}>
      {hasJoin ? (
        <Card padding="space_2">
          {joinInfo.contactText ? <ListItem testID="club-about-contact" title={t('clubs.about.contact')} subtitle={joinInfo.contactText} meta={t(copied === 'contact' ? 'date.copied' : 'clubs.about.copy')} onPress={() => copy('contact', joinInfo.contactText)} /> : null}
          {joinInfo.signupLink ? <ListItem testID="club-about-signup" title={t('clubs.about.signup')} subtitle={joinInfo.signupLink} onPress={() => (link ? void Linking.openURL(link) : copy('signup', joinInfo.signupLink))} /> : null}
          {joinInfo.ig ? <ListItem testID="club-about-ig" title="Instagram" subtitle={joinInfo.ig} onPress={() => void Linking.openURL(instagramUrl(joinInfo.ig))} /> : null}
          {joinInfo.xhs ? <ListItem testID="club-about-xhs" title={t('clubs.about.xhs')} subtitle={joinInfo.xhs} meta={t(copied === 'xhs' ? 'date.copied' : 'clubs.about.copy')} onPress={() => copy('xhs', joinInfo.xhs)} /> : null}
        </Card>
      ) : null}
      <Card padding="space_2">
        {members.filter((member) => member.role === 'admin').map((member) => (
          <ListItem key={member.id} testID={`club-about-admin-${member.id}`} title={member.nickname || member.username} subtitle={t('clubs.role.admin')} leading={<Avatar size="space_8" uri={member.avatar} fallbackText={member.nickname || member.username} />} onPress={() => router.push(`/users/${member.id}` as never)} />
        ))}
        <ListItem variant="action" title={t('clubs.members', { n: members.length })} />
      </Card>
      {basicInfo.viewer.canManage ? (
        <Button testID="club-profile-manage" label={t('clubs.manage')} variant="secondary" fullWidth onPress={() => router.push(`/clubs/${profile.id}/manage` as never)} />
      ) : null}
    </View>
  );
}

export function ClubProfileScreen({ clubId }: { clubId: string }): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { t } = useI18n();
  const id = asPositiveId(clubId);
  const [profile, setProfile] = React.useState<ClubProfile | null>(null);
  const [loading, setLoading] = React.useState(id !== null);
  const [error, setError] = React.useState<AppError | null>(id === null ? { kind: 'content' } : null);
  const [tab, setTab] = React.useState<Tab>('activities');
  const [publishing, setPublishing] = React.useState(false);
  const follow = useClubFollow({
    clubId: id ?? 0,
    following: profile?.basicInfo.viewer.following ?? false,
    followers: profile?.basicInfo.followers ?? 0,
  });

  const load = React.useCallback(async () => {
    if (id === null) return;
    setLoading(true);
    setError(null);
    try {
      setProfile(readClubProfile(await getClubProfile(id)));
    } catch (cause) {
      setProfile(null);
      setError(appError(cause));
    } finally {
      setLoading(false);
    }
  }, [id]);
  const session = useSession();
  // 冷启动深链时登录态恢复得比第一次请求晚：登录态一变就重读，否则管理员看不到发布和管理
  React.useEffect(() => { void load(); }, [load, session.isSignedIn]);

  const login = useLoginSheet();
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const toggleFollow = (): void => {
    if (session.isSignedIn) void follow.toggle();
    else if (id !== null) login.ask('auth.sheet.follow', () => void resumeIfOff(
      async () => readClubProfile(await getClubProfile(id)).basicInfo.viewer.following,
      () => toggleClubFollow(id),
      () => loadRef.current()
    ));
  };

  if (id === null) {
    return (
      <Screen titleKey="clubs.title" showMailbox={false} testID="club-profile-unavailable">
        <EmptyState kind="noResult" title={t('clubs.unavailable')} actionLabel={t('clubs.back')} onAction={() => router.replace('/clubs' as never)} />
      </Screen>
    );
  }
  if (loading) return <Screen titleKey="clubs.title" showMailbox={false} testID="club-profile-loading"><LoadingState /></Screen>;
  if (error || profile === null) {
    return (
      <Screen titleKey="clubs.title" showMailbox={false} testID="club-profile-error">
        <ErrorState error={error ?? { kind: 'unknown' }} onAction={() => void load()} />
      </Screen>
    );
  }

  const { basicInfo, members } = profile;
  const activities = activityCards(profile.activities);
  const posts = postCards(profile.posts).map((post) => ({ ...post, clubName: basicInfo.name, clubAvatar: basicInfo.avatar }));
  const emptyText = (key: 'clubs.activitiesEmpty' | 'clubs.feedEmpty'): React.ReactElement => <Text role="body" colorToken="text-muted" align="center">{t(key)}</Text>;
  return (
    <Screen titleKey="clubs.title" showMailbox={false} testID="club-profile">
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: theme.space('space_12') * 2 }}>
        <View style={{ height: theme.space('space_12') * 2, backgroundColor: theme.color['action-primary'].value }} />
        <View style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_2') }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -theme.space('space_6') }}>
            <Avatar kind="club" size="space_12" uri={basicInfo.avatar} fallbackText={basicInfo.name} />
            <Button
              testID="club-profile-follow"
              size="small"
              variant={follow.following ? 'secondary' : 'primary'}
              label={t(follow.following ? 'clubs.unfollow' : 'clubs.follow')}
              disabled={follow.state === 'working'}
              onPress={toggleFollow}
            />
          </View>
          <Text role="title" emphasis="strong">{basicInfo.name}</Text>
          <Text testID="club-profile-followers" role="caption" colorToken="text-muted">
            {[basicInfo.category ? t(CATEGORY_LABELS[basicInfo.category]) : '', t('clubs.followers', { n: follow.followers }), t('clubs.members', { n: members.length })].filter(Boolean).join(' · ')}
          </Text>
          {basicInfo.description ? <Text role="body">{basicInfo.description}</Text> : null}
          {login.sheet}
          <ClubActionNotice state={follow.state} testID="club-profile-follow-notice" onLogin={() => router.push('/login')} />
        </View>
        <UnderlineFilter
          testID="club-profile-tabs"
          options={[
            { key: 'activities', labelKey: 'clubs.activities' },
            { key: 'posts', labelKey: 'clubs.posts' },
            { key: 'about', labelKey: 'clubs.about.title' },
          ]}
          selectedKey={tab}
          onSelect={(key) => setTab(key as Tab)}
        />
        <View style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
          {tab === 'activities' ? (
            activities.length > 0 ? activities.map((activity) => <ActivityCard key={activity.id} testID={`club-profile-activity-${activity.id}`} activity={activity} />) : emptyText('clubs.activitiesEmpty')
          ) : tab === 'posts' ? (
            posts.length > 0 ? posts.map((post) => <PostCard key={post.id} testID={`club-profile-post-${post.id}`} post={post} />) : emptyText('clubs.feedEmpty')
          ) : <About profile={profile} />}
        </View>
      </ScrollView>
      {basicInfo.viewer.canManage ? <Fab testID="club-profile-publish" Icon={Plus} accessibilityLabel={t('clubs.publish')} onPress={() => setPublishing(true)} /> : null}
      <ActionSheet
        testID="club-publish-sheet"
        visible={publishing}
        actions={[{ key: 'clubActivity', label: t('clubs.publishActivity') }, { key: 'clubPost', label: t('clubs.publishPost') }]}
        cancelLabel={t('action.cancel')}
        onCancel={() => setPublishing(false)}
        onSelect={(type) => {
          setPublishing(false);
          router.push({ pathname: '/publish/[type]', params: { type, clubId: String(profile.id) } } as never);
        }}
      />
    </Screen>
  );
}
