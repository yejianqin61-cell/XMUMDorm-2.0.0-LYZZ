/**
 * 结账（SH-05，issue 237）。价格由服务端核定；能否下单以服务端返回的时段为准，不看手机时钟。
 * 结果未知（超时、断网、5xx）时保留下单标识，先查回订单，再用同一内容重试。
 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Input } from '@/components/ui/Input';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { useI18n, type MessageKey } from '@/i18n';
import { createShopApi } from '../../../../shared/api/shop';
import { money } from '../../../../shared/utils/shop';
import { pick } from './data';
import { emptyAddress, readAddress, readCart, readCheckoutInfo, type Address, type Cart, type CheckoutInfo } from './orderData';
import { clearPending, newOrderKey, readPending, writePending, type PendingOrder } from './pendingOrder';
import { SignInFirst } from './SignInFirst';

export function ShopCheckoutScreen({ slug }: { slug: string }): React.ReactElement {
  const session = useSession();
  return <Screen testID="screen-shop-checkout" titleKey="shop.checkout" bottomMode="own">
    {session.isSignedIn ? <CheckoutBody slug={slug} /> : <SignInFirst />}
  </Screen>;
}

const FIELDS: readonly { key: keyof Address; label: MessageKey; max: number }[] = [
  { key: 'contact_name', label: 'shop.contactName', max: 100 },
  { key: 'contact', label: 'shop.contact', max: 120 },
  { key: 'building', label: 'shop.building', max: 40 },
  { key: 'room', label: 'shop.room', max: 30 },
];

function CheckoutBody({ slug }: { slug: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const api = React.useMemo(() => createShopApi(slug), [slug]);
  const cart = useCanteenResource<Cart>(() => api.cart(), readCart, [slug]);
  const info = useCanteenResource<CheckoutInfo>(() => api.catalog(), readCheckoutInfo, [slug]);
  const [address, setAddress] = React.useState<Address>(emptyAddress);
  const touched = React.useRef(false);
  const [slotId, setSlotId] = React.useState<number | null>(null);
  const [methodId, setMethodId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<PendingOrder | null>(null);
  const [notice, setNotice] = React.useState<MessageKey | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const busy = React.useRef(false);

  // 用 ref 拿路由：它的引用变化不该让下面的恢复流程重跑
  const routerRef = React.useRef(router);
  routerRef.current = router;
  const done = React.useCallback(async (orderId: number) => {
    await clearPending(slug);
    routerRef.current.replace(`/shop/${slug}/orders/${orderId}` as never);
  }, [slug]);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = readAddress(await api.address());
        if (active && !touched.current) setAddress(saved);
      } catch { /* 带不出历史地址就手填 */ }
      const last = await readPending(slug);
      if (!last || !active) return;
      setPending(last);
      try {
        const found = (await api.requestOrder(last.key)) as { id?: number } | null;
        if (active && found?.id) await done(found.id);
      } catch { /* 仍然未知：保留标识 */ }
    })();
    return () => { active = false; };
  }, [api, done, slug]);

  const submit = async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setNotice(null);
    const order = pending ?? {
      key: newOrderKey(),
      body: { address, slot_id: slotId, payment_method: methodId, expected_total_cents: cart.data?.totalCents },
    };
    try {
      await writePending(slug, order);
      const result = (await api.checkout(order.body, order.key)) as { order: { id: number } };
      await done(result.order.id);
    } catch (error) {
      const failure = error as { status?: number; body?: { code?: string } };
      if (failure.status && failure.status < 500) {
        // 服务端明确拒绝：这个标识作废，刷新后让用户重新确认
        await clearPending(slug);
        setPending(null);
        setNotice(failure.body?.code === 'PRICE_CHANGED' ? 'shop.priceChanged' : failure.status === 409 ? 'shop.conflict' : 'shop.invalid');
        cart.reload();
        info.reload();
      } else {
        setPending(order);
        setNotice('shop.unknown');
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  if (!cart.data || !info.data) {
    const failed = cart.error ?? info.error;
    return failed ? <ErrorState testID="shop-checkout-error" error={failed} onAction={() => { cart.reload(); info.reload(); }} />
      : <LoadingState testID="shop-checkout-loading" />;
  }
  if (cart.data.lines.length === 0 && !pending) {
    return <EmptyState testID="shop-checkout-empty" kind="noResult" title={t('shop.cartEmpty')} actionLabel={t('shop.browse')} onAction={() => router.replace(`/shop/${slug}` as never)} />;
  }
  const { slots, methods, open } = info.data;
  const ready = slots.some((slot) => slot.id === slotId) && methods.some((method) => method.id === methodId)
    && FIELDS.every((field) => address[field.key].trim());

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    {notice ? <InlineNotice testID="shop-checkout-notice" tone="warning" message={t(notice)} /> : null}
    {open && slots.length > 0 ? null : <InlineNotice testID="shop-checkout-closed" tone="warning" message={t('shop.closed')} />}
    {slots.length > 0 ? <Checkbox testID="shop-slot" label={t('shop.slot')} groupLabel={t('shop.slot')}
      options={slots.map((slot) => ({ value: String(slot.id), label: `${slot.date} ${pick(locale, slot.labelZh, slot.labelEn)}`, state: slot.id === slotId ? 'checked' : 'unchecked' }))}
      onToggleOption={(value) => setSlotId(Number(value))} /> : null}
    {FIELDS.map((field) => <Input key={field.key} testID={`shop-address-${field.key}`} label={t(field.label)} maxLength={field.max} required
      value={address[field.key]} editable={!pending && !submitting}
      onChangeText={(next) => { touched.current = true; setAddress((current) => ({ ...current, [field.key]: next })); }} />)}
    {methods.length > 0 ? <Checkbox testID="shop-method" label={t('shop.method')} groupLabel={t('shop.method')}
      options={methods.map((method) => ({ value: method.id, label: pick(locale, method.nameZh, method.nameEn), state: method.id === methodId ? 'checked' : 'unchecked' }))}
      onToggleOption={setMethodId} /> : <InlineNotice testID="shop-no-method" tone="warning" message={t('shop.noMethod')} />}
    <View style={{ gap: theme.space('space_2') }}>
      <Text role="headline" emphasis="strong">{t('shop.total', { amount: money(cart.data.totalCents) })}</Text>
      <Button testID="shop-submit" fullWidth loading={submitting} disabled={!pending && !ready}
        label={t(pending ? 'action.retry' : 'shop.submit')} onPress={() => void submit()} />
    </View>
  </ScrollView>;
}
