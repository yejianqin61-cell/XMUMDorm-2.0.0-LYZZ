/** 商品详情的「加入购物车」：游客先看登录面板，登录后回到本商品由本人再点。 */
import * as React from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { createShopApi } from '../../../../shared/api/shop';
import { readCart } from './orderData';

export function AddToCart({ slug, productId, soldOut }: { slug: string; productId: number; soldOut: boolean }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const session = useSession();
  const login = useLoginSheet();
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<MessageKey | null>(null);

  const add = async (): Promise<void> => {
    if (!session.isSignedIn) { login.ask('auth.sheet.join'); return; }
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      const api = createShopApi(slug);
      // 接口收的是目标数量，先取当前值再加一
      const current = readCart(await api.cart())?.lines.find((line) => line.id === productId)?.quantity ?? 0;
      await api.setQuantity(productId, current + 1);
      setResult('shop.added');
    } catch (error) {
      setResult((error as { status?: number }).status === 409 ? 'shop.noStock' : 'shop.failed');
    } finally {
      setBusy(false);
    }
  };

  return <View style={{ gap: theme.space('space_2') }}>
    {login.sheet}
    <Button testID="shop-add" fullWidth label={t('shop.addToCart')} loading={busy} disabled={soldOut} onPress={() => void add()} />
    {result ? <Text testID="shop-add-result" role="label" colorToken={result === 'shop.added' ? 'text-secondary' : 'text-danger'}>{t(result)}</Text> : null}
  </View>;
}
