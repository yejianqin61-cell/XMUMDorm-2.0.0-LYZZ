/** 活动详情（线框 2026-12-26 ④）：时间地点成卡片，点赞和报名固定在底部 */
import * as React from 'react';
import { Linking, Share, View } from 'react-native';
import { useRouter } from 'expo-router';
import Heart from 'lucide-react-native/icons/heart';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Pressable } from '@/components/ui/Pressable';
import { ListItem } from '@/components/ui/ListItem';
import { MediaGrid } from '@/components/ui/MediaGrid';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { DetailScreen } from '@/proto/P3';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { resumeIfOff } from '@/features/auth/resumeIfOff';
import { useSession } from '@/features/auth/session';
import { classifyAuthFailure, isSessionInvalid } from '@/features/auth/authFailure';
import { createTodo } from '@/features/todos/todoApi';
import { formatWhen, type TimeLocale } from '@/shared/time';
import { getActivityDetail, toggleClubLike } from '../../../../shared/api/clubs';
import { ActivityReminderSwitch } from './ActivityReminderSwitch';
import { STATUS_LABELS } from './cards';
import { exportClubActivityRegistrationsToDevice } from './exportRegistrations';
import { readClubActivityDetail, type ClubActivityDetail } from './model';
import { appError, asPositiveId, ClubActionNotice, ClubDetailState, detailLabels } from './shared';
import { useClubActivityRegistration } from './useClubActivityRegistration';
import { useClubComments } from './useClubComments';
import { useClubLike } from './useClubLike';

const pad = (n: number): string => String(n).padStart(2, '0');

function clock(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function activityTimeRange(time: string | null, endTime: string | null, locale: TimeLocale): string {
  if (!time) return '';
  const start = formatWhen(time, locale, { clock: true });
  if (!endTime) return start;
  const sameDay = new Date(time).toDateString() === new Date(endTime).toDateString();
  return `${start} – ${sameDay ? clock(endTime) : formatWhen(endTime, locale, { clock: true })}`;
}

/** 写进待办的内容：和网页同一套字段 */
export function activityTodo(detail: ClubActivityDetail): Record<string, unknown> {
  const start = detail.time ? new Date(detail.time) : null;
  const valid = start !== null && !Number.isNaN(start.getTime());
  return {
    title: detail.title,
    description: [detail.clubName, detail.location, detail.summary].filter(Boolean).join(' | '),
    priority: 2,
    due_date: valid ? `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}` : null,
    due_time: valid ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : null,
    list_type: 'club',
  };
}

export function ClubActivityDetailScreen({ activityId }: { activityId: string }): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const { t, locale } = useI18n();
  const session = useSession();
  const id = asPositiveId(activityId);
  const [detail, setDetail] = React.useState<ClubActivityDetail | null>(null);
  const [loading, setLoading] = React.useState(id !== null);
  const [error, setError] = React.useState<AppError | null>(id === null ? { kind: 'content' } : null);
  const registration = useClubActivityRegistration(id);
  const like = useClubLike({ targetType: 'activity', targetId: id ?? 0, liked: detail?.viewer.liked ?? false, count: detail?.stats.likes ?? 0 });
  const comments = useClubComments('activity', id ?? 0);
  const [exporting, setExporting] = React.useState(false);
  const [exportFailed, setExportFailed] = React.useState(false);
  const [todo, setTodo] = React.useState<'idle' | 'working' | 'added' | 'failed'>('idle');
  React.useEffect(() => { setExporting(false); setExportFailed(false); setTodo('idle'); }, [id]);
  const load = React.useCallback(async () => {
    if (id === null) return;
    setLoading(true); setError(null);
    try { setDetail(readClubActivityDetail(await getActivityDetail(id))); }
    catch (cause) { setDetail(null); setError(appError(cause)); }
    finally { setLoading(false); }
  }, [id]);
  // 冷启动时登录态恢复得晚：一变就重读权限和点赞状态
  React.useEffect(() => { void load(); }, [load, session.isSignedIn]);
  const login = useLoginSheet();
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const toggleLike = (): void => {
    if (session.isSignedIn) void like.toggle();
    else if (id !== null) login.ask('auth.sheet.like', () => void resumeIfOff(
      async () => readClubActivityDetail(await getActivityDetail(id)).viewer.liked,
      () => toggleClubLike('activity', id),
      () => loadRef.current()
    ));
  };
  const back = (): void => {
    if (router.canGoBack()) router.back();
    else router.replace(detail ? `/clubs/${detail.clubId}` as never : '/clubs' as never);
  };
  if (detail === null) return <ClubDetailState loading={loading} error={error} onRetry={() => void load()} onBack={back} testID="club-activity-detail" />;
  const current = registration.snapshot ?? detail.registration;
  const exportRegistrations = async (): Promise<void> => {
    if (id === null || !detail.viewer.canManage || exporting) return;
    setExporting(true); setExportFailed(false);
    try { await exportClubActivityRegistrationsToDevice(id); }
    catch (cause) {
      if (isSessionInvalid(classifyAuthFailure(cause))) await session.handleAuthFailure(cause);
      setExportFailed(true);
    }
    finally { setExporting(false); }
  };
  const addTodo = async (): Promise<void> => {
    setTodo('working');
    try { await createTodo(activityTodo(detail)); setTodo('added'); }
    catch (cause) {
      if (isSessionInvalid(classifyAuthFailure(cause))) await session.handleAuthFailure(cause);
      setTodo('failed');
    }
  };
  const range = activityTimeRange(detail.time, detail.endTime, locale);
  const status = detail.status === 'upcoming' || detail.status === 'ongoing' || detail.status === 'ended' ? detail.status : null;
  const signup = detail.signupLink && /^https?:\/\//.test(detail.signupLink) ? detail.signupLink : null;
  return (
    <DetailScreen
      testID="club-activity-detail"
      title={detail.title}
      author={{ kind: 'named', name: detail.clubName, onPressAuthor: () => router.push(`/clubs/${detail.clubId}` as never) }}
      metaLabel={status ? t(STATUS_LABELS[status]) : undefined}
      onBack={back}
      interactions={{}}
      hideActions
      topBar={<Button testID="club-activity-share" variant="link" size="small" label={t('clubs.share')} onPress={() => void Share.share({ message: `${detail.title}\nxmumdorm://clubs/activity/${detail.id}` }).catch(() => undefined)} />}
      hero={detail.images.length > 0 ? <MediaGrid testID="club-activity-media" variant="hero" uris={detail.images} /> : undefined}
      body={<>
        {login.sheet}
        <ClubActionNotice state={like.state} testID="club-like-notice" onLogin={() => router.push('/login')} />
        <ClubActionNotice state={registration.state} testID="club-activity-registration-notice" onLogin={() => router.push('/login')} />
        <Card padding="space_2">
          {range ? <ListItem variant="action" testID="club-activity-time" title={t('clubs.activity.time')} subtitle={range} /> : null}
          {detail.location ? <ListItem variant="action" testID="club-activity-location" title={t('clubs.activity.location')} subtitle={detail.location} /> : null}
          <View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
            <Text testID="club-activity-registration-count" role="body">{t('clubs.registrationCount', { n: current.count })}</Text>
          </View>
          {detail.signupLink ? <ListItem testID="club-activity-signup-link" title={t('clubs.about.signup')} subtitle={detail.signupLink} onPress={signup ? () => void Linking.openURL(signup) : undefined} /> : null}
          {session.isSignedIn && id !== null ? <View style={{ paddingHorizontal: theme.space('space_4') }}><ActivityReminderSwitch activityId={id} registered={current.registered} /></View> : null}
        </Card>
        {detail.summary ? <Text role="body">{detail.summary}</Text> : null}
        <Button testID="club-activity-todo" variant="secondary" label={t(todo === 'added' ? 'clubs.todoAdded' : 'clubs.addTodo')} loading={todo === 'working'} disabled={todo === 'added'} onPress={() => void addTodo()} />
        {todo === 'failed' ? <Text role="body" colorToken="text-danger">{t('clubs.todoFailed')}</Text> : null}
        {detail.viewer.canManage ? <Button testID="club-activity-export-registrations" variant="secondary" label={t('clubs.exportRegistrations')} loading={exporting} onPress={() => void exportRegistrations()} /> : null}
        {exportFailed ? <Text role="body" colorToken="text-danger">{t('clubs.exportFailed')}</Text> : null}
        {comments.body}
      </>}
      comments={comments.comments}
      labels={detailLabels(t)}
      footer={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_2'), backgroundColor: theme.color['bg-surface'].value }}>
          <Pressable testID="club-activity-detail-like" accessibilityRole="button" accessibilityState={{ selected: like.liked }} accessibilityLabel={`${t('square.guides.like')}，${like.count}`} onPress={toggleLike}
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_1'), minHeight: theme.touchTarget, minWidth: theme.touchTarget }}>
            <Icon source={Heart} size="body" tint={like.liked ? 'brand' : 'secondary'} />
            <Text role="label" colorToken={like.liked ? 'text-brand' : 'text-secondary'}>{String(like.count)}</Text>
          </Pressable>
          {/* 社团管理员不用报名（后端会拒绝）；已结束且没报过名的不给按 */}
          {detail.viewer.canManage ? null : (
          <View style={{ flex: 1 }}>
            <Button
              testID="club-activity-registration"
              fullWidth
              label={t(current.registered ? 'clubs.cancelRegistration' : status === 'ended' ? 'clubs.status.ended' : 'clubs.register')}
              disabled={status === 'ended' && !current.registered}
              variant={current.registered ? 'secondary' : 'primary'}
              loading={registration.state === 'working'}
              onPress={() => {
                // 报名是承诺类操作：只说明原因，登录后回到本页由本人再点
                if (!session.isSignedIn) login.ask('auth.sheet.join');
                else void (current.registered ? registration.cancel() : registration.register());
              }}
            />
          </View>
          )}
        </View>
      }
    />
  );
}
