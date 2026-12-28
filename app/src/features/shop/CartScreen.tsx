/** 购物车（SH-04，issue 237）：数量存在服务端，改动失败就按服务端的值显示。 */
import * as React from 'react';
import ShoppingCart from 'lucide-react-native/icons/shopping-cart';
import { ScrollView, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Minus from 'lucide-react-native/icons/minus';
import Plus from 'lucide-react-native/icons/plus';

import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { IconButton } from '@/components/ui/IconButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { LoadingState } from '@/components/ui/LoadingState';
import { Card } from '@/components/ui/Card';
import { Screen, useScreenInsets } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { CanteenMedia } from '@/features/square/CanteenMedia';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { useI18n } from '@/i18n';
import { createShopApi } from '../../../../shared/api/shop';
import { money } from '../../../../shared/utils/shop';
import { pick } from './data';
import { readCart, type Cart, type CartLine } from './orderData';
import { SignInFirst } from './SignInFirst';

export function ShopCartScreen({ slug }: { slug: string }): React.ReactElement {
  const session = useSession();
  return <Screen testID="screen-shop-cart" titleKey="shop.cart" bottomMode="own">
    {session.isSignedIn ? <CartBody slug={slug} /> : <SignInFirst />}
  </Screen>;
}

function CartBody({ slug }: { slug: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const { insets } = useScreenInsets();
  const router = useRouter();
  const cart = useCanteenResource<Cart>(() => createShopApi(slug).cart(), readCart, [slug]);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<'stock' | 'other' | null>(null);
  // 从结账页返回时购物车可能已经清空，重新拉一次
  const reload = React.useRef(cart.reload);
  reload.current = cart.reload;
  const seen = React.useRef(false);
  useFocusEffect(React.useCallback(() => {
    if (seen.current) reload.current();
    seen.current = true;
  }, []));

  const change = async (line: CartLine, quantity: number): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await createShopApi(slug).setQuantity(line.id, quantity);
    } catch (error) {
      setFailed((error as { status?: number }).status === 409 ? 'stock' : 'other');
    } finally {
      // 成败都以服务端为准：失败时数量自然回到原值
      cart.reload();
      setBusy(false);
    }
  };

  if (!cart.data) return cart.loading ? <LoadingState testID="shop-cart-loading" /> : <ErrorState testID="shop-cart-error" error={cart.error ?? { kind: 'unknown' }} onAction={cart.reload} />;
  if (cart.data.lines.length === 0) {
    return <EmptyState testID="shop-cart-empty" kind="firstRun" icon={ShoppingCart} title={t('shop.cartEmpty')} actionLabel={t('shop.browse')} onAction={() => router.replace(`/shop/${slug}` as never)} />;
  }
  // 有下架或超库存的行时先处理，否则服务端会拒单
  const blocked = cart.data.lines.some((line) => line.unavailable || line.quantity > line.stock);

  return <View style={{ flex: 1 }}>
    <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    {failed ? <InlineNotice testID="shop-cart-failed" tone="warning" message={t(failed === 'stock' ? 'shop.noStock' : 'shop.failed')} /> : null}
    {cart.data.lines.map((line) => {
      const name = pick(locale, line.nameZh, line.nameEn);
      return <Card key={line.id} testID={`shop-cart-line-${line.id}`} variant="outlined" padding="space_3"><View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
        <CanteenMedia uri={line.image} name={name} style={{ width: theme.space('space_12'), height: theme.space('space_12') }} />
        <View style={{ flex: 1, minWidth: 0, gap: theme.space('space_1') }}>
          <Text role="body">{name}</Text>
          <Text role="label" colorToken="text-secondary">{money(line.priceCents)}</Text>
          {line.unavailable ? <Text role="label" colorToken="text-danger">{t('shop.soldOut')}</Text>
            : line.quantity > line.stock ? <Text role="label" colorToken="text-danger">{t('shop.stock', { n: line.stock })}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
            <IconButton testID={`shop-cart-less-${line.id}`} Icon={Minus} accessibilityLabel={t('shop.less')} disabled={busy || line.quantity <= 1} onPress={() => void change(line, line.quantity - 1)} />
            <Text role="body">{String(line.quantity)}</Text>
            <IconButton testID={`shop-cart-more-${line.id}`} Icon={Plus} accessibilityLabel={t('shop.more')} disabled={busy || line.unavailable || line.quantity >= Math.min(line.stock, 99)} onPress={() => void change(line, line.quantity + 1)} />
            <Button testID={`shop-cart-remove-${line.id}`} variant="link" size="small" label={t('shop.remove')} disabled={busy} onPress={() => void change(line, 0)} />
          </View>
        </View>
      </View></Card>;
    })}
    </ScrollView>
    {/* 合计与结算固定在底部 */}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), padding: theme.space('space_4'), paddingBottom: theme.space('space_4') + insets.bottom, backgroundColor: theme.color['bg-surface'].value }}>
      <View style={{ flex: 1 }}><Text testID="shop-cart-total" role="headline" emphasis="strong">{t('shop.total', { amount: money(cart.data.totalCents) })}</Text></View>
      <Button testID="shop-cart-checkout" label={t('shop.checkout')} disabled={blocked || busy} onPress={() => router.push(`/shop/${slug}/checkout` as never)} />
    </View>
  </View>;
}
