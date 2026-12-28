/** 加一件进购物车：游客先看登录面板。店铺页的「＋」和商品页的按钮共用。 */
import * as React from 'react';

import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { useSession } from '@/features/auth/session';
import type { MessageKey } from '@/i18n';
import { createShopApi } from '../../../../shared/api/shop';
import { readCart } from './orderData';

export function useAddToCart(slug: string, onAdded?: () => void) {
  const session = useSession();
  const login = useLoginSheet();
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<MessageKey | null>(null);
  const lock = React.useRef(false);

  const add = async (productId: number): Promise<void> => {
    if (!session.isSignedIn) { login.ask('auth.sheet.join'); return; }
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setResult(null);
    try {
      const api = createShopApi(slug);
      // 接口收的是目标数量，先取当前值再加一
      const current = readCart(await api.cart())?.lines.find((line) => line.id === productId)?.quantity ?? 0;
      await api.setQuantity(productId, current + 1);
      setResult('shop.added');
      onAdded?.();
    } catch (error) {
      setResult((error as { status?: number }).status === 409 ? 'shop.noStock' : 'shop.failed');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return { add, busy, result, sheet: <>{login.sheet}</> };
}
