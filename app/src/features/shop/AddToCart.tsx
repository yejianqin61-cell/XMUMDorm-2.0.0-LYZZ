/** 商品详情的「加入购物车」：游客先看登录面板，登录后回到本商品由本人再点。 */
import * as React from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { useAddToCart } from './useAddToCart';

export function AddToCart({ slug, productId, soldOut }: { slug: string; productId: number; soldOut: boolean }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const cart = useAddToCart(slug);
  return <View style={{ gap: theme.space('space_2'), paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
    {cart.sheet}
    {cart.result ? <Text testID="shop-add-result" role="label" colorToken={cart.result === 'shop.added' ? 'text-secondary' : 'text-danger'}>{t(cart.result)}</Text> : null}
    <Button testID="shop-add" fullWidth label={t(soldOut ? 'shop.soldOut' : 'shop.addToCart')} loading={cart.busy} disabled={soldOut} onPress={() => void cart.add(productId)} />
  </View>;
}
