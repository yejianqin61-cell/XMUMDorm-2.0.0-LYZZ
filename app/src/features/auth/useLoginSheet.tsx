/**
 * 需要登录时的提示层（issue 160）：先说清楚「登录后可以___」，再进登录页；
 * 登录成功回到原页面并续做 `resume`。
 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { useOptionalScreenInsets } from '@/components/ui/Screen';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { MessageKey } from '@/i18n/zh';
import { setAfterLogin } from './afterLogin';

type Request = { action: MessageKey; resume?: () => void };

export function useLoginSheet(): {
  ask: (action: MessageKey, resume?: () => void) => void;
  sheet: React.ReactElement | null;
} {
  const [request, setRequest] = React.useState<Request | null>(null);
  const ask = React.useCallback((action: MessageKey, resume?: () => void) => setRequest({ action, resume }), []);
  return {
    ask,
    sheet: request ? <LoginSheet request={request} onClose={() => setRequest(null)} /> : null,
  };
}

function LoginSheet({ request, onClose }: { request: Request; onClose: () => void }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const insets = useOptionalScreenInsets();
  return (
    <BottomSheet
      testID="login-sheet"
      visible
      title={t('auth.sheet.title', { action: t(request.action) })}
      closeLabel={t('action.close')}
      onClose={onClose}
      bottomInset={insets?.insets.bottom}
      heightRatio={0.35}
    >
      <View style={{ gap: theme.space('space_3') }}>
        <Button
          testID="login-sheet-login"
          label={t('auth.login')}
          variant="primary"
          fullWidth
          onPress={() => {
            onClose();
            if (request.resume) setAfterLogin(request.resume);
            router.push('/login');
          }}
        />
        <Button
          testID="login-sheet-register"
          label={t('auth.toRegister')}
          variant="secondary"
          fullWidth
          onPress={() => {
            onClose();
            if (request.resume) setAfterLogin(request.resume);
            router.push('/register');
          }}
        />
      </View>
    </BottomSheet>
  );
}
