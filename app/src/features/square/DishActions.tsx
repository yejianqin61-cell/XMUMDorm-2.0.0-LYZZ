import * as React from 'react';
import { tapFeedback } from '@/shared/haptics';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import Heart from 'lucide-react-native/icons/heart';
import Pencil from 'lucide-react-native/icons/pencil';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { Icon } from '@/components/ui/Icon';
import { Pressable } from '@/components/ui/Pressable';
import { ErrorState } from '@/components/ui/ErrorState';
import { useSession } from '@/features/auth/session';
import { timetableIdentity } from '@/features/tools/cacheIdentity';
import { toToolsError } from '@/features/tools/requestError';
import { useI18n } from '@/i18n';
import { useTheme } from '@/design-system/theme';
import type { AppError } from '@/i18n/errors';
import { addFavoriteProduct, removeFavoriteProduct, getProductFavoriteStatus } from '../../../../shared/api/canteen';
import { invalidateCanteen } from './canteenCache';

/** Private favorite reads stay separate from the public dish cache. */
export function DishActions({ productId, children }: { productId: number; children?: React.ReactNode }): React.ReactElement {
  const session = useSession();
  return <OwnedDishActions key={`${productId}:${timetableIdentity().epoch}:${session.status}`} productId={productId}>{children}</OwnedDishActions>;
}
function OwnedDishActions({ productId, children }: { productId: number; children?: React.ReactNode }): React.ReactElement {
  const session = useSession();
  const { t } = useI18n();
  const theme = useTheme();
  const [favorited, setFavorited] = React.useState<boolean | null>(null);
  const [busy, setBusy] = React.useState(session.status === 'signedIn');
  const [error, setError] = React.useState<AppError | null>(null);
  const [nonce, setNonce] = React.useState(0);
  const writeBusy = React.useRef(false);
  const mounted = React.useRef(false);
  const authRef = React.useRef(session.handleAuthFailure);
  React.useEffect(() => { authRef.current = session.handleAuthFailure; }, [session.handleAuthFailure]);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const owner = timetableIdentity().epoch;
  React.useEffect(() => {
    if (session.status !== 'signedIn') return;
    let cancelled = false;
    const active = () => !cancelled && owner === timetableIdentity().epoch;
    setBusy(true); setError(null);
    void getProductFavoriteStatus(productId).then((value) => {
      if (!active()) return;
      if (typeof value?.favorited !== 'boolean') throw { kind: 'unknown' };
      setFavorited(value.favorited);
    }).catch(async (failure: unknown) => {
      if (!active()) return;
      const auth = await authRef.current(failure);
      if (active()) setError({ ...toToolsError(failure, auth), target: t('canteen.favorite.title'), params: { rule: t('canteen.favorite.serverRule') } });
    }).finally(() => { if (active()) setBusy(false); });
    return () => { cancelled = true; };
  }, [productId, owner, nonce, session.status, t]);
  const login = useLoginSheet();
  const favoriteAfterLogin = async () => {
    try {
      const status = await getProductFavoriteStatus(productId);
      if (status?.favorited === false) {
        await addFavoriteProduct(productId);
        await invalidateCanteen().catch(() => undefined);
      }
    } catch {
      // 失败时按钮按服务端真实状态显示，用户可再点
    }
    if (mounted.current) setNonce((value) => value + 1);
  };
  const toggle = async () => {
    // 续做时先查状态再补收藏：接口是开关语义，已收藏的不能再点
    if (session.status !== 'signedIn') { login.ask('auth.sheet.favorite', () => void favoriteAfterLogin()); return; }
    if (favorited === null || writeBusy.current || busy) return;
    writeBusy.current = true; setBusy(true); setError(null);
    const active = () => mounted.current && owner === timetableIdentity().epoch;
    let rereading = false;
    try {
      if (favorited) await removeFavoriteProduct(productId); else await addFavoriteProduct(productId);
      if (!active()) return;
      if (!favorited) tapFeedback();
      await invalidateCanteen().catch(() => undefined);
      if (active()) { rereading = true; setFavorited(null); setNonce((value) => value + 1); }
    } catch (failure) {
      if (!active()) return;
      const auth = await session.handleAuthFailure(failure);
      if (active()) setError({ ...toToolsError(failure, auth), target: t('canteen.favorite.title'), params: { rule: t('canteen.favorite.serverRule') } });
    } finally { writeBusy.current = false; if (active() && !rereading) setBusy(false); }
  };
  const FavoriteHeart = React.useCallback((props: React.ComponentProps<typeof Heart>) => <Heart {...props} fill={favorited ? props.color : 'none'} />, [favorited]);
  return <View style={{ gap: theme.space('space_2') }}>
    {login.sheet}
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.space('space_2') }}>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      <View style={{ alignItems: 'center' }}>
        <IconButton testID="dish-favorite" Icon={FavoriteHeart} disabled={busy || session.status === 'restoring' || (session.status === 'signedIn' && favorited === null)} accessibilityLabel={t(favorited ? 'canteen.favorite.remove' : 'canteen.favorite.add')} onPress={() => void toggle()} />
        <Text role="caption" colorToken="text-secondary">{t(favorited ? 'canteen.favorite.remove' : 'canteen.favorite.add')}</Text>
      </View>
    </View>
    {error ? <ErrorState testID="dish-favorite-error" error={error} onAction={() => setNonce((value) => value + 1)} /> : null}
  </View>;
}

/** 右下角悬浮「写点评」（原型 Dish）。这是本页动作，不是发布入口。 */
export function DishReviewButton({ productId }: { productId: number }): React.ReactElement {
  const session = useSession();
  const router = useRouter();
  const { t } = useI18n();
  const theme = useTheme();
  const login = useLoginSheet();
  const writeReview = () => {
    const open = () => router.push({ pathname: '/canteen/review/[id]', params: { id: String(productId) } });
    if (session.status === 'signedIn') { open(); return; }
    login.ask('auth.sheet.review', open);
  };
  const size = theme.space('space_12') + theme.space('space_2');
  return <>
    {login.sheet}
    <View pointerEvents="box-none" style={{ position: 'absolute', right: theme.space('space_4'), bottom: theme.space('space_4') }}>
      <Pressable testID="dish-review" accessibilityLabel={t('canteen.review.submit')} disabled={session.status === 'restoring'} onPress={writeReview}
        style={{ width: size, height: size, borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['action-accent'].value,
          borderWidth: theme.borderWidth('border_width_brutal'), borderColor: theme.color['border-strong'].value }}>
        <Icon source={Pencil} size="large" tint="onAccent" />
      </Pressable>
    </View>
  </>;
}
