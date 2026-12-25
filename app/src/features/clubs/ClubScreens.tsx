/** 社团：我的社团与动态详情；首页、主页、活动详情、管理页在各自文件里 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingState } from '@/components/ui/LoadingState';
import { MediaGrid } from '@/components/ui/MediaGrid';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { DetailScreen } from '@/proto/P3';
import { formatWhen } from '@/shared/time';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { resumeIfOff } from '@/features/auth/resumeIfOff';
import { useSession } from '@/features/auth/session';
import { getClubPostDetail, listMyClubs, toggleClubLike } from '../../../../shared/api/clubs';
import { readClubPostDetail, type ClubPostDetail } from './model';
import { appError, asPositiveId, ClubActionNotice, ClubDetailState, detailLabels } from './shared';
import { useClubComments } from './useClubComments';
import { useClubLike } from './useClubLike';

export { ClubDiscoveryScreen } from './ClubHomeScreen';
export { ClubProfileScreen } from './ClubProfileScreen';
export { ClubActivityDetailScreen } from './ClubActivityDetailScreen';
export { ClubManageScreen } from './ClubManageScreen';

type MyClub = { id: number; name: string; description: string; followers: number; role: 'admin' | 'member'; avatar: string | null };

function readMyClubs(value: unknown): readonly MyClub[] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray((value as { list?: unknown }).list)) {
    throw new Error('Invalid my clubs');
  }
  return (value as { list: unknown[] }).list.map((row) => {
    const item = row && typeof row === 'object' && !Array.isArray(row) ? row as Record<string, unknown> : null;
    if (!item || !Number.isSafeInteger(item.id) || Number(item.id) <= 0 || typeof item.name !== 'string' || typeof item.description !== 'string' || !Number.isSafeInteger(item.followers) || Number(item.followers) < 0 || (item.role !== 'admin' && item.role !== 'member')) throw new Error('Invalid my clubs');
    return { id: Number(item.id), name: item.name, description: item.description, followers: Number(item.followers), role: item.role, avatar: typeof item.avatar === 'string' ? item.avatar : null };
  });
}

export function MyClubsScreen(): React.ReactElement {
  const router = useRouter();
  const { t } = useI18n();
  const theme = useTheme();
  const [rows, setRows] = React.useState<readonly MyClub[] | null>(null);
  const [error, setError] = React.useState<ReturnType<typeof appError> | null>(null);
  const load = React.useCallback(async () => {
    setRows(null); setError(null);
    try { setRows(readMyClubs(await listMyClubs())); }
    catch (cause) { setError(appError(cause)); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  const displayRows = rows ?? [];
  return (
    <Screen titleKey="clubs.my" showMailbox={false} testID="my-clubs-screen" scroll>
      {rows === null && error === null ? <LoadingState /> : error ? <ErrorState error={error} onAction={() => void load()} /> : displayRows.length === 0 ? <EmptyState testID="my-clubs-empty" kind="firstRun" title={t('clubs.myEmpty')} actionLabel={t('clubs.discover')} onAction={() => router.push('/clubs' as never)} /> : (
        <View style={{ padding: theme.space('space_4'), gap: theme.space('space_2') }}>
          {displayRows.map((club) => (
            <Card key={club.id} padding="space_2">
              <ListItem testID={`my-club-row-${club.id}`} title={club.name} subtitle={t('clubs.followers', { n: club.followers })} meta={t(club.role === 'admin' ? 'clubs.role.admin' : 'clubs.role.member')} leading={<Avatar kind="club" size="space_12" uri={club.avatar} fallbackText={club.name} />} variant="nav" onPress={() => router.push(`/clubs/${club.id}` as never)} />
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

export function ClubPostDetailScreen({ postId }: { postId: string }): React.ReactElement {
  const router = useRouter();
  const { t, locale } = useI18n();
  const id = asPositiveId(postId);
  const [detail, setDetail] = React.useState<ClubPostDetail | null>(null);
  const [loading, setLoading] = React.useState(id !== null);
  const [error, setError] = React.useState<ReturnType<typeof appError> | null>(id === null ? { kind: 'content' } : null);
  const like = useClubLike({ targetType: 'post', targetId: id ?? 0, liked: detail?.viewer.liked ?? false, count: detail?.stats.likes ?? 0 });
  const comments = useClubComments('post', id ?? 0);
  const load = React.useCallback(async () => {
    if (id === null) return;
    setLoading(true); setError(null);
    try { setDetail(readClubPostDetail(await getClubPostDetail(id))); }
    catch (cause) { setDetail(null); setError(appError(cause)); }
    finally { setLoading(false); }
  }, [id]);
  const session = useSession();
  React.useEffect(() => { void load(); }, [load, session.isSignedIn]);
  const login = useLoginSheet();
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const toggleLike = (): void => {
    if (session.isSignedIn) void like.toggle();
    else if (id !== null) login.ask('auth.sheet.like', () => void resumeIfOff(
      async () => readClubPostDetail(await getClubPostDetail(id)).viewer.liked,
      () => toggleClubLike('post', id),
      () => loadRef.current()
    ));
  };
  const back = (): void => {
    if (router.canGoBack()) router.back();
    else router.replace(detail ? `/clubs/${detail.clubId}` as never : '/clubs' as never);
  };
  if (detail === null) return <ClubDetailState loading={loading} error={error} onRetry={() => void load()} onBack={back} testID="club-post-detail" />;
  return (
    <DetailScreen
      testID="club-post-detail"
      title={detail.title}
      author={{ kind: 'named', name: detail.clubName }}
      metaLabel={detail.createdAt ? formatWhen(detail.createdAt, locale) : undefined}
      onBack={back}
      onToggleLike={toggleLike}
      interactions={{ liked: like.liked, likeCount: like.count, commentCount: detail.stats.comments }}
      hero={detail.images.length > 0 ? <MediaGrid testID="club-post-media" variant="hero" uris={detail.images} /> : undefined}
      body={<>{login.sheet}<ClubActionNotice state={like.state} testID="club-like-notice" onLogin={() => router.push('/login')} /><Text role="body">{detail.content}</Text>{comments.body}</>}
      comments={comments.comments}
      labels={detailLabels(t)}
    />
  );
}
