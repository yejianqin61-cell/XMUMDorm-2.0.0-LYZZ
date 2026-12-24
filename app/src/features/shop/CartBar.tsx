/** 店铺页底部的购物车条。游客或取不到购物车时只显示入口。 */
import * as React from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { createShopApi } from '../../../../shared/api/shop';
import { money } from '../../../../shared/utils/shop';
import { readCart, type Cart } from './orderData';

export function CartBar({ slug, version, onOpen }: { slug: string; version: number; onOpen: () => void }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const { isSignedIn } = useSession();
  const [cart, setCart] = React.useState<Cart | null>(null);

  React.useEffect(() => {
    let alive = true;
    if (!isSignedIn) { setCart(null); return; }
    void (async () => {
      try {
        const next = readCart(await createShopApi(slug).cart());
        if (alive) setCart(next);
      } catch { /* 只留入口 */ }
    })();
    return () => { alive = false; };
  }, [slug, version, isSignedIn]);

  const count = cart?.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0;
  return (
    <View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
      <Surface testID="shop-cart-bar" rounded="radius_large" bordered="subtle" padding="space_2">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), paddingLeft: theme.space('space_2') }}>
          <View style={{ flex: 1 }}>
            {count > 0 && cart ? <Text testID="shop-cart-summary" role="label" emphasis="strong">{t('shop.summary', { n: count, amount: money(cart.totalCents) })}</Text> : null}
          </View>
          <Button testID="shop-open-cart" label={t('shop.cart')} onPress={onOpen} />
        </View>
      </Surface>
    </View>
  );
}
