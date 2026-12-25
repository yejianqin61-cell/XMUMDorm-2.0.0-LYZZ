/** 管理社团（线框 2026-12-26 ⑥）：资料 / 内容 / 成员。行上不放删除键，动作收进 ⋯ */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import Ellipsis from 'lucide-react-native/icons/ellipsis';

import { ActionSheet } from '@/components/ui/ActionSheet';
import { AlertDialog } from '@/components/ui/AlertDialog';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Input } from '@/components/ui/Input';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Text } from '@/components/ui/Text';
import { TextArea } from '@/components/ui/TextArea';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useTheme } from '@/design-system/theme';
import { formatWhen } from '@/shared/time';
import { useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { classifyAuthFailure, isSessionInvalid } from '@/features/auth/authFailure';
import { useSession } from '@/features/auth/session';
import { addClubMember, deleteClubActivity, deleteClubPost, getClubProfile, removeClubMember, updateClub, updateClubActivityStatus } from '../../../../shared/api/clubs';
import { STATUS_LABELS } from './cards';
import { exportClubActivityRegistrationsToDevice } from './exportRegistrations';
import { activityCards, CLUB_CATEGORIES, postCards, readClubProfile, type ClubCategory, type ClubProfile } from './model';
import { appError, asPositiveId, CATEGORY_LABELS, ClubActionNotice, type ClubActionNoticeState } from './shared';

type Tab = 'info' | 'content' | 'members';
type Member = ClubProfile['members'][number];
type Menu = { title: string; actions: { key: string; label: string; danger?: boolean; run: () => void }[] };

function failureOf(cause: unknown): ClubActionNoticeState {
  const failure = classifyAuthFailure(cause);
  return isSessionInvalid(failure) ? 'login' : failure === 'sanctioned' ? 'denied' : 'failed';
}

function InfoForm({ profile, onSaved }: { profile: ClubProfile; onSaved: () => Promise<void> }): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { t } = useI18n();
  const { basicInfo, joinInfo } = profile;
  const [values, setValues] = React.useState({
    name: basicInfo.name,
    description: basicInfo.description,
    contactText: joinInfo.contactText,
    signupLink: joinInfo.signupLink,
    ig: joinInfo.ig,
    xhs: joinInfo.xhs,
  });
  const [category, setCategory] = React.useState<ClubCategory | null>(basicInfo.category);
  const [logo, setLogo] = React.useState<{ uri: string; name: string; type: string } | null>(null);
  const [state, setState] = React.useState<'idle' | 'working' | 'saved' | ClubActionNoticeState>('idle');
  const set = (key: keyof typeof values) => (next: string): void => { setValues((current) => ({ ...current, [key]: next })); setState('idle'); };

  const pickLogo = async (): Promise<void> => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset?.uri) return;
    const type = asset.mimeType ?? 'image/jpeg';
    setLogo({ uri: asset.uri, name: `logo.${type.split('/')[1] ?? 'jpg'}`, type });
    setState('idle');
  };
  const save = async (): Promise<void> => {
    if (!values.name.trim()) return;
    setState('working');
    const form = new FormData();
    Object.entries(values).forEach(([key, value]) => form.append(key, value.trim()));
    if (category) form.append('category', category);
    if (logo) form.append('logo', logo as unknown as Blob);
    try {
      await updateClub(profile.id, form);
      setState('saved');
      await onSaved();
    } catch (cause) {
      setState(failureOf(cause));
    }
  };

  return (
    <View style={{ gap: theme.space('space_3') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
        <Avatar kind="club" size="space_12" uri={logo?.uri ?? basicInfo.avatar} fallbackText={values.name} />
        <Button testID="club-manage-logo" variant="secondary" size="small" label={t('clubs.info.logo')} onPress={() => void pickLogo()} />
      </View>
      <Input testID="club-info-name" label={t('clubs.info.name')} value={values.name} onChangeText={set('name')} />
      <UnderlineFilter
        testID="club-info-category"
        tone="light"
        options={CLUB_CATEGORIES.map((key) => ({ key, labelKey: CATEGORY_LABELS[key] }))}
        selectedKey={category ?? ''}
        onSelect={(key) => { setCategory(key as ClubCategory); setState('idle'); }}
      />
      <TextArea testID="club-info-description" label={t('clubs.info.description')} value={values.description} onChangeText={set('description')} />
      <Input testID="club-info-contact" label={t('clubs.about.contact')} value={values.contactText} onChangeText={set('contactText')} />
      <Input testID="club-info-signup" label={t('clubs.about.signup')} value={values.signupLink} onChangeText={set('signupLink')} />
      <Input testID="club-info-ig" label="Instagram" value={values.ig} onChangeText={set('ig')} />
      <Input testID="club-info-xhs" label={t('clubs.about.xhs')} value={values.xhs} onChangeText={set('xhs')} />
      {state === 'saved' ? <InlineNotice testID="club-info-saved" tone="success" message={t('clubs.info.saved')} /> : null}
      {state === 'login' || state === 'denied' || state === 'failed' ? <ClubActionNotice state={state} testID="club-manage-notice" onLogin={() => router.push('/login')} /> : null}
      <Button testID="club-info-save" fullWidth label={t('action.save')} loading={state === 'working'} disabled={!values.name.trim()} onPress={() => void save()} />
    </View>
  );
}

function Row({ title, subtitle, menuID, menuLabel, onMenu, testID }: { title: string; subtitle: string; menuID: string; menuLabel: string; onMenu?: () => void; testID: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <Card testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        <View style={{ flex: 1, gap: theme.space('space_1') }}>
          <Text role="body" emphasis="strong" numberOfLines={2}>{title}</Text>
          <Text role="caption" colorToken="text-muted">{subtitle}</Text>
        </View>
        {onMenu ? <IconButton testID={menuID} Icon={Ellipsis} accessibilityLabel={menuLabel} onPress={onMenu} /> : null}
      </View>
    </Card>
  );
}

export function ClubManageScreen({ clubId, initialTab = 'content' }: { clubId: string; initialTab?: Tab }): React.ReactElement {
  const router = useRouter();
  const { t, locale } = useI18n();
  const theme = useTheme();
  const id = asPositiveId(clubId);
  const { isSignedIn: signedIn } = useSession();
  const [profile, setProfile] = React.useState<ClubProfile | null>(null);
  const [loading, setLoading] = React.useState(id !== null);
  const [error, setError] = React.useState<AppError | null>(id === null ? { kind: 'content' } : null);
  const [tab, setTab] = React.useState<Tab>(initialTab);
  const [menu, setMenu] = React.useState<Menu | null>(null);
  const [removing, setRemoving] = React.useState<Member | null>(null);
  const [deleting, setDeleting] = React.useState<{ title: string; run: () => Promise<unknown> } | null>(null);
  const [actionError, setActionError] = React.useState<ClubActionNoticeState | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState<'member' | 'admin'>('member');
  const [inviteError, setInviteError] = React.useState<'missing' | ClubActionNoticeState | null>(null);
  // 只有第一次显示整页加载：保存后重读时不能把表单和页签清掉
  const load = React.useCallback(async () => {
    if (id === null) return;
    setError(null);
    try { setProfile(readClubProfile(await getClubProfile(id))); }
    catch (cause) { setProfile(null); setError(appError(cause)); }
    finally { setLoading(false); }
  }, [id]);
  React.useEffect(() => { setLoading(id !== null); void load(); }, [load, id, signedIn]);
  const back = (): void => router.replace(id === null ? '/clubs' as never : `/clubs/${id}` as never);
  const mutate = async (operation: () => Promise<unknown>): Promise<void> => {
    setActionError(null);
    try {
      // 失败由 request() 抛出；成功时返回的可能是 data 本身，⛔ 不要再查 status
      await operation();
      await load();
    } catch (cause) {
      setActionError(failureOf(cause));
    }
  };

  if (id === null) {
    return <Screen titleKey="clubs.manage" showMailbox={false} testID="club-manage-unavailable"><EmptyState kind="noResult" title={t('clubs.unavailable')} actionLabel={t('clubs.back')} onAction={back} /></Screen>;
  }
  if (loading) return <Screen titleKey="clubs.manage" showMailbox={false}><LoadingState /></Screen>;
  if (error || profile === null) {
    return <Screen titleKey="clubs.manage" showMailbox={false} testID="club-manage-unavailable"><ErrorState error={error ?? { kind: 'unknown' }} onAction={() => void load()} /></Screen>;
  }
  if (!profile.basicInfo.viewer.canManage) {
    return <Screen titleKey="clubs.manage" showMailbox={false} testID="club-manage-denied"><EmptyState kind="broken" title={t('clubs.manageDenied')} actionLabel={t('clubs.back')} onAction={back} /></Screen>;
  }

  const invite = async (): Promise<void> => {
    const email = inviteEmail.trim();
    if (!email) return;
    setInviteError(null);
    try {
      await addClubMember(profile.id, email, inviteRole);
      setInviteEmail('');
      await load();
    } catch (cause) {
      if ((cause as { status?: unknown } | null)?.status === 404) { setInviteError('missing'); return; }
      setInviteError(failureOf(cause));
    }
  };
  const activities = activityCards(profile.activities);
  const posts = postCards(profile.posts);

  const activityMenu = (activity: (typeof activities)[number]): Menu => {
    const ended = activity.status === 'ended';
    return {
      title: activity.title,
      actions: [
        { key: 'status', label: t(ended ? 'clubs.reopen' : 'clubs.markEnded'), run: () => void mutate(() => updateClubActivityStatus(activity.id, ended ? 'ongoing' : 'ended')) },
        { key: 'export', label: t('clubs.exportRegistrations'), run: () => void mutate(() => exportClubActivityRegistrationsToDevice(activity.id)) },
        { key: 'delete', label: t('clubs.deleteActivity'), danger: true, run: () => setDeleting({ title: activity.title, run: () => deleteClubActivity(activity.id) }) },
      ],
    };
  };

  return (
    <Screen titleKey="clubs.manage" showMailbox={false} testID="club-manage" scroll>
      <UnderlineFilter
        testID="club-manage-tabs"
        options={[
          { key: 'info', labelKey: 'clubs.info.title' },
          { key: 'content', labelKey: 'clubs.content' },
          { key: 'members', labelKey: 'clubs.membersTab' },
        ]}
        selectedKey={tab}
        onSelect={(key) => setTab(key as Tab)}
      />
      <View style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
        {actionError ? <ClubActionNotice state={actionError} testID="club-manage-notice" onLogin={() => router.push('/login')} /> : null}
        {tab === 'info' ? <InfoForm profile={profile} onSaved={load} /> : null}
        {tab === 'content' ? (
          <>
            {activities.length === 0 && posts.length === 0 ? <Text role="body" colorToken="text-muted" align="center">{t('clubs.feedEmpty')}</Text> : null}
            {activities.map((activity) => (
              <Row
                key={`a-${activity.id}`}
                testID={`club-manage-activity-${activity.id}`}
                title={activity.title}
                subtitle={[t('clubs.activities'), activity.status ? t(STATUS_LABELS[activity.status]) : '', activity.registered === null ? '' : t('clubs.registrationCount', { n: activity.registered })].filter(Boolean).join(' · ')}
                menuID={`club-manage-activity-menu-${activity.id}`}
                menuLabel={t('clubs.more')}
                onMenu={() => setMenu(activityMenu(activity))}
              />
            ))}
            {posts.map((post) => (
              <Row
                key={`p-${post.id}`}
                testID={`club-manage-post-${post.id}`}
                title={post.title || post.content}
                subtitle={[t('clubs.posts'), post.createdAt ? formatWhen(post.createdAt, locale) : ''].filter(Boolean).join(' · ')}
                menuID={`club-manage-post-menu-${post.id}`}
                menuLabel={t('clubs.more')}
                onMenu={() => setMenu({ title: post.title || post.content, actions: [{ key: 'delete', label: t('clubs.deletePost'), danger: true, run: () => setDeleting({ title: post.title || post.content, run: () => deleteClubPost(post.id) }) }] })}
              />
            ))}
          </>
        ) : null}
        {tab === 'members' ? (
          <>
            <Input
              testID="club-manage-invite-input"
              kind="email"
              value={inviteEmail}
              onChangeText={(next) => { setInviteEmail(next); if (inviteError !== null) setInviteError(null); }}
              label={t('clubs.invite.label')}
              placeholder={t('clubs.invite.placeholder')}
              clearable
            />
            <SegmentedControl
              testID="club-manage-invite-role"
              value={inviteRole}
              onChange={(next) => setInviteRole(next === 'admin' ? 'admin' : 'member')}
              options={[{ value: 'member', label: t('clubs.role.member') }, { value: 'admin', label: t('clubs.role.admin') }]}
            />
            <Button testID="club-manage-invite" label={t('clubs.invite.action')} disabled={!inviteEmail.trim()} onPress={() => void invite()} />
            {inviteError === 'missing' ? (
              <InlineNotice testID="club-manage-invite-error" tone="danger" message={t('clubs.invite.missing')} />
            ) : inviteError !== null ? (
              <ClubActionNotice state={inviteError} testID="club-manage-notice" onLogin={() => router.push('/login')} />
            ) : null}
            <Text role="headline">{t('clubs.members', { n: profile.members.length })}</Text>
            {profile.members.map((member) => (
              <Row
                key={member.id}
                testID={`club-manage-member-${member.id}`}
                title={member.nickname || member.username}
                subtitle={t(member.role === 'admin' ? 'clubs.role.admin' : 'clubs.role.member')}
                menuID={`club-manage-member-menu-${member.id}`}
                menuLabel={t('clubs.more')}
                onMenu={member.role === 'member' ? () => setMenu({ title: member.nickname, actions: [{ key: 'remove', label: t('clubs.removeMember'), danger: true, run: () => setRemoving(member) }] }) : undefined}
              />
            ))}
          </>
        ) : null}
      </View>
      <ActionSheet
        testID="club-manage-sheet"
        visible={menu !== null}
        title={menu?.title}
        actions={menu?.actions ?? []}
        cancelLabel={t('action.cancel')}
        onCancel={() => setMenu(null)}
        onSelect={(key) => { const action = menu?.actions.find((item) => item.key === key); setMenu(null); action?.run(); }}
      />
      <AlertDialog testID="club-manage-delete-dialog" visible={deleting !== null} variant="danger" title={t('clubs.deleteTitle')} body={deleting?.title ?? ''} confirmLabel={t('clubs.delete')} cancelLabel={t('action.cancel')} onCancel={() => setDeleting(null)} onConfirm={() => { const target = deleting; setDeleting(null); if (target) void mutate(target.run); }} />
      <AlertDialog testID="club-manage-remove-dialog" visible={removing !== null} variant="danger" title={t('clubs.removeMember')} body={t('clubs.removeMemberBody')} confirmLabel={t('clubs.removeMember')} cancelLabel={t('action.cancel')} onCancel={() => setRemoving(null)} onConfirm={() => { const member = removing; setRemoving(null); if (member) void mutate(() => removeClubMember(profile.id, member.id)); }} />
    </Screen>
  );
}
