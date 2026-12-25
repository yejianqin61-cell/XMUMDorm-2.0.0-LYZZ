/** 订单列表、详情与付款截图（SH-06…08，issue 237）。学生侧只看进度，不推进状态。 */
import * as React from 'react';
import Receipt from 'lucide-react-native/icons/receipt';
import { Image, Linking, ScrollView, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';

import { AlertDialog } from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListItem } from '@/components/ui/ListItem';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import { offlineRead, useOfflineStale } from '@/shared/offline';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { LoadingState } from '@/components/ui/LoadingState';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { readTokenSync } from '@/features/auth/tokenStore';
import { toToolsError } from '@/features/tools/requestError';
import { useTheme } from '@/design-system/theme';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { useI18n, type MessageKey } from '@/i18n';
import { getUploadUrl } from '../../../../shared/api/config';
import { createShopApi } from '../../../../shared/api/shop';
import { money } from '../../../../shared/utils/shop';
import { pick } from './data';
import { readOrder, readOrderPage, reorderShort, type Order, type OrderStatus } from './orderData';
import { SignInFirst } from './SignInFirst';

const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const PROOF_LIMIT = 5 * 1024 * 1024;
const POLL_MS = 15_000;

/** 待核实分两种显示：没凭证是「待付款」（沿用 Web） */
const STATUS_KEYS: Record<Exclude<OrderStatus, 'pending_verification'>, MessageKey> = {
  confirmed: 'shop.status.confirmed', preparing: 'shop.status.preparing', delivering: 'shop.status.delivering',
  completed: 'shop.status.completed', cancelled: 'shop.status.cancelled',
};
export function statusKey(status: OrderStatus, hasProof: boolean): MessageKey {
  if (status === 'pending_verification') return hasProof ? 'shop.status.verifying' : 'shop.status.unpaid';
  return STATUS_KEYS[status];
}

export function ShopOrdersScreen({ slug }: { slug: string }): React.ReactElement {
  const session = useSession();
  return <Screen testID="screen-shop-orders" titleKey="shop.orders" bottomMode="own">
    {session.isSignedIn ? <OrderList slug={slug} /> : <SignInFirst />}
  </Screen>;
}

function OrderList({ slug }: { slug: string }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const cached = useOfflineStale(`orders:${slug}`);
  const router = useRouter();
  const { pagination, dispatch } = useListPagination({ initial: { hasMore: true } });
  const [orders, setOrders] = React.useState<readonly Order[]>([]);
  const page = React.useRef(0);
  const pending = React.useRef(false);

  const load = React.useCallback(async (mode: 'refresh' | 'append') => {
    if (pending.current) return;
    pending.current = true;
    const next = mode === 'refresh' ? 1 : page.current + 1;
    dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
    try {
      const fetchPage = () => createShopApi(slug).orders(next);
      const data = readOrderPage(next === 1 ? await offlineRead(`orders:${slug}`, fetchPage) : await fetchPage());
      if (!data) throw new Error('Invalid orders');
      page.current = next;
      setOrders((current) => (mode === 'refresh' ? data.orders : [...current, ...data.orders]));
      dispatch({ type: mode === 'refresh' ? 'refresh:success' : 'append:success', hasMore: data.hasMore });
    } catch (error) {
      dispatch({ type: mode === 'refresh' ? 'refresh:failure' : 'append:failure', error: toToolsError(error) });
    } finally {
      pending.current = false;
    }
  }, [dispatch, slug]);

  useFocusEffect(React.useCallback(() => { void load('refresh'); }, [load]));

  return <ListScreen<Order> testID="shop-orders" tabs={cached ? <OfflineBanner testID="shop-orders-stale" variant="stale" message={t('offline.stale')} actionLabel={t('action.refresh')} onAction={() => void load('refresh')} /> : undefined} data={orders} keyExtractor={(order) => String(order.id)} pagination={pagination}
    onRefresh={() => void load('refresh')} onRetryRefresh={() => void load('refresh')}
    onEndReached={() => void load('append')} onRetryAppend={() => void load('append')}
    labels={{ retryLabel: t('action.retry'), endLabel: t('screen.list.end'),
      empty: { kind: 'firstRun', icon: Receipt, title: t('shop.noOrders'), actionLabel: t('shop.browse'), onAction: () => router.replace(`/shop/${slug}` as never) } }}
    renderItem={(order) => <View style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_3') }}>
      <Card testID={`shop-order-${order.id}`} variant="interactive" padding="space_4" accessibilityLabel={`#${order.id}`}
        onPress={() => router.push(`/shop/${slug}/orders/${order.id}` as never)}>
        <View style={{ gap: theme.space('space_1') }}>
          <Text role="body" emphasis="strong">{`#${order.id} · ${t(statusKey(order.status, order.hasProof))}`}</Text>
          <Text role="caption" colorToken="text-secondary">{`${order.date} · ${money(order.totalCents)}`}</Text>
        </View>
      </Card>
    </View>} />;
}

export function ShopOrderScreen({ slug, orderId }: { slug: string; orderId: string }): React.ReactElement {
  const session = useSession();
  return <Screen testID="screen-shop-order" titleKey="shop.orders" bottomMode="own">
    {session.isSignedIn ? <OrderDetail slug={slug} orderId={orderId} /> : <SignInFirst />}
  </Screen>;
}

function OrderDetail({ slug, orderId }: { slug: string; orderId: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const api = React.useMemo(() => createShopApi(slug), [slug]);
  const resource = useCanteenResource<Order>(() => offlineRead(`order:${slug}:${orderId}`, () => api.order(Number(orderId))), readOrder, [slug, orderId]);
  const cachedOrder = useOfflineStale(`order:${slug}:${orderId}`);
  const [notice, setNotice] = React.useState<MessageKey | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [version, setVersion] = React.useState(0);

  // 只在本页聚焦时轮询进度
  const reload = React.useRef(resource.reload);
  reload.current = resource.reload;
  useFocusEffect(React.useCallback(() => {
    const timer = setInterval(() => reload.current(), POLL_MS);
    return () => clearInterval(timer);
  }, []));

  const run = async (task: () => Promise<unknown>, failed: MessageKey): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try { await task(); } catch { setNotice(failed); } finally { setBusy(false); }
  };

  const upload = () => run(async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.8 });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    if (!asset?.uri || !PROOF_TYPES.includes(asset.mimeType ?? '')) { setNotice('shop.proofType'); return; }
    if ((asset.fileSize ?? 0) > PROOF_LIMIT) { setNotice('shop.proofSize'); return; }
    // RN 的 FormData 收 { uri, name, type }
    await api.uploadProof(Number(orderId), { uri: asset.uri, name: asset.fileName ?? 'receipt.jpg', type: asset.mimeType });
    setVersion((value) => value + 1);
    resource.reload();
  }, 'shop.uploadFailed');

  const remove = () => run(async () => {
    await api.deleteProof(Number(orderId));
    resource.reload();
  }, 'shop.failed');

  const again = () => run(async () => {
    const changes = await api.reorder(Number(orderId));
    if (reorderShort(changes)) setNotice('shop.reorderShort');
    else router.push(`/shop/${slug}/cart` as never);
  }, 'shop.failed');

  const order = resource.data;
  if (!order) {
    if (resource.loading) return <LoadingState testID="shop-order-loading" />;
    // 别人的订单也只说不存在
    return resource.error?.kind === 'content'
      ? <View style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}><Text testID="shop-order-gone" role="body">{t('shop.orderGone')}</Text><Button label={t('shop.orders')} onPress={() => router.replace(`/shop/${slug}/orders` as never)} /></View>
      : <ErrorState testID="shop-order-error" error={resource.error ?? { kind: 'unknown' }} onAction={resource.reload} />;
  }
  const unpaid = order.status === 'pending_verification';
  const proofUri = getUploadUrl(`${api.proofUrl(order.id)}?v=${version}`) as string;
  const block = { gap: theme.space('space_2') };

  return <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_4') }}>
    {cachedOrder ? <OfflineBanner testID="shop-order-stale" variant="stale" message={t('offline.stale')} actionLabel={t('action.refresh')} onAction={resource.reload} /> : null}
    {notice ? <InlineNotice testID="shop-order-notice" tone="warning" message={t(notice)} /> : null}
    <View style={block}>
      <Text testID="shop-order-status" role="headline" emphasis="strong">{`#${order.id} · ${t(statusKey(order.status, order.hasProof))}`}</Text>
      <Text role="label" colorToken="text-secondary">{`${order.date} ${pick(locale, order.slotZh, order.slotEn)}`}</Text>
      <Text role="label" colorToken="text-secondary">{`${order.address.contact_name} · ${order.address.contact} · ${order.address.building} ${order.address.room}`}</Text>
    </View>
    <View style={block}>
      {order.lines.map((line) => <Text key={line.productId} role="body">{`${pick(locale, line.nameZh, line.nameEn)} × ${line.quantity} · ${money(line.priceCents * line.quantity)}`}</Text>)}
      <Text testID="shop-order-total" role="headline" emphasis="strong">{t('shop.total', { amount: money(order.totalCents) })}</Text>
    </View>
    {order.method && order.status !== 'cancelled' ? <View style={block}>
      <Text role="headline" emphasis="strong">{pick(locale, order.method.nameZh, order.method.nameEn)}</Text>
      {unpaid && order.method.qr ? <Image testID="shop-qr" source={{ uri: order.method.qr }} resizeMode="contain" accessibilityLabel={t('shop.qr')} style={{ width: '100%', aspectRatio: 1 }} /> : null}
      {unpaid && order.method.url ? <Button testID="shop-pay-link" variant="secondary" label={t('shop.payLink')} onPress={() => void Linking.openURL(order.method!.url!)} /> : null}
    </View> : null}
    {order.hasProof ? <Image testID="shop-proof" source={{ uri: proofUri, headers: { Authorization: `Bearer ${readTokenSync() ?? ''}` } }}
      resizeMode="contain" accessibilityLabel={t('shop.proof')} style={{ width: '100%', aspectRatio: 1 }} /> : null}
    {unpaid ? <View style={block}>
      <Button testID="shop-upload" fullWidth loading={busy} label={t(order.hasProof ? 'shop.reupload' : 'shop.upload')} onPress={() => void upload()} />
      {order.hasProof ? <Button testID="shop-proof-delete" variant="link" disabled={busy} label={t('shop.deleteProof')} onPress={() => setConfirmDelete(true)} /> : null}
    </View> : null}
    <Button testID="shop-reorder" variant="secondary" disabled={busy} label={t('shop.reorder')} onPress={() => void again()} />
    {notice === 'shop.reorderShort' ? <Button testID="shop-reorder-cart" variant="link" label={t('shop.cart')} onPress={() => router.push(`/shop/${slug}/cart` as never)} /> : null}
    <AlertDialog testID="shop-proof-confirm" visible={confirmDelete} title={t('shop.deleteProof')} confirmLabel={t('shop.deleteProof')} cancelLabel={t('action.cancel')}
      onConfirm={() => { setConfirmDelete(false); void remove(); }} onCancel={() => setConfirmDelete(false)} />
  </ScrollView>;
}
