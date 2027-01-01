/**
 * 发码前的人机验证（Cloudflare Turnstile，`docs/specs/账号/注册.md` §3）。它没有原生版，
 * 所以内嵌我们网站上的 `captcha.html`，通过后把 token 传回来。服务端没启用时什么都不显示。
 */
import * as React from 'react';
import { Linking, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import WebViewComponent from 'react-native-webview';

import { Button } from '@/components/ui/Button';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { getQueryClient } from '@/shared/queryClient';
import { getCaptchaSiteKey } from '../../../../shared/api/auth';

// 库的类型声明缺陷，写法同 SchoolSystemWebView
const WebView = WebViewComponent<object>;
const PAGE = 'https://www.xmumdorm.com/captcha.html';
/** Turnstile 标准框高 65，留一点余量 */
const BOX_HEIGHT = 72;

export type CaptchaState = {
  required: boolean;
  token: string;
  round: number;
  setToken: (token: string) => void;
  reset: () => void;
  ready: boolean;
};

/** `ready` 为 false 时不能发码；每次发码后要 `reset`，一个 token 只能用一次 */
export function useCaptcha(): CaptchaState {
  const { data: siteKey } = useQuery({ queryKey: ['captcha'], queryFn: getCaptchaSiteKey, staleTime: 5 * 60 * 1000, retry: 1 }, getQueryClient());
  const [token, setToken] = React.useState('');
  const [round, setRound] = React.useState(0);
  const reset = React.useCallback(() => {
    setToken('');
    setRound((n) => n + 1);
  }, []);
  const required = Boolean(siteKey);
  return { required, token, round, setToken, reset, ready: !required || token !== '' };
}

function readMessage(data: string): { type?: unknown; token?: unknown } {
  try {
    return (JSON.parse(data) as { type?: unknown; token?: unknown } | null) ?? {};
  } catch {
    return {};
  }
}

export function Captcha({ captcha }: { captcha: CaptchaState }): React.ReactElement | null {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const [failed, setFailed] = React.useState(false);
  if (!captcha.required) return null;

  const fail = (): void => {
    captcha.setToken('');
    setFailed(true);
  };
  if (failed) {
    return (
      <View style={{ gap: theme.space('space_2') }}>
        <InlineNotice testID="captcha-failed" tone="warning" message={t('auth.captchaFailed')} />
        <Button testID="captcha-retry" label={t('action.retry')} variant="secondary" size="small" onPress={() => { setFailed(false); captcha.reset(); }} />
      </View>
    );
  }
  return (
    <View style={{ height: BOX_HEIGHT }}>
      <WebView
        key={captcha.round}
        testID="captcha"
        source={{ uri: `${PAGE}?theme=${theme.scheme}&lang=${locale}` }}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        originWhitelist={['https://*', 'about:*']}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        scrollEnabled={false}
        onOpenWindow={(event) => void Linking.openURL(event.nativeEvent.targetUrl)}
        onError={fail}
        onHttpError={fail}
        onMessage={(event) => {
          const message = readMessage(event.nativeEvent.data);
          if (message.type === 'captcha-token' && typeof message.token === 'string') captcha.setToken(message.token);
          else if (message.type === 'captcha-error') fail();
        }}
      />
    </View>
  );
}
