/** 游客直接打开购物车、结账或订单时的出口 */
import * as React from 'react';
import { useRouter } from 'expo-router';

import { EmptyState } from '@/components/ui/EmptyState';
import { useI18n } from '@/i18n';

export function SignInFirst(): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  return <EmptyState testID="shop-sign-in" kind="noResult" title={t('shop.signIn')} actionLabel={t('auth.login')} onAction={() => router.push('/login')} />;
}
