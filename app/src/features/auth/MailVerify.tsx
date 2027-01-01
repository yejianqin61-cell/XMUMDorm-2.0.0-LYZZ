/**
 * 「收不到验证码」的备用验证（`docs/specs/账号/注册.md` §3）：学生用学校邮箱把代码发给我们，
 * 收到后自动填好验证码。服务端没配置时什么都不显示。父组件用 `key={email}`，换邮箱就重新开始。
 */

import * as React from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useQuery } from '@tanstack/react-query';

import { Button } from '@/components/ui/Button';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { getQueryClient } from '@/shared/queryClient';
import { checkMailVerify, isMailVerifyEnabled, startMailVerify } from '../../../../shared/api/auth';
import { emailErrorKey } from './register';

type Ticket = { address: string; token: string };
type Result = { expired: boolean; verificationCode: string | null };

const isDone = (data: Result | undefined): boolean => Boolean(data?.verificationCode || data?.expired);

const START_ERRORS: Record<string, MessageKey> = {
  EMAIL_TAKEN: 'auth.emailTaken',
  EMAIL_UNKNOWN: 'auth.emailUnknown',
  SEND_LIMIT: 'auth.sendLimit',
};

export function MailVerify({ email, scene, onVerified }: {
  email: string;
  scene: 'register' | 'reset_password';
  onVerified: (code: string) => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const theme = useTheme();
  const [ticket, setTicket] = React.useState<Ticket | null>(null);
  const [errorKey, setErrorKey] = React.useState<MessageKey | null>(null);
  const [starting, setStarting] = React.useState(false);
  const [copied, setCopied] = React.useState('');

  const { data: enabled } = useQuery({ queryKey: ['mail-verify'], queryFn: isMailVerifyEnabled, staleTime: 5 * 60 * 1000, retry: false }, getQueryClient());
  const { data: result } = useQuery<Result>({
    queryKey: ['mail-verify', email, scene, ticket?.token],
    queryFn: () => checkMailVerify(email, scene, ticket?.token ?? ''),
    enabled: ticket !== null,
    retry: false,
    gcTime: 0,
    refetchInterval: (query) => (isDone(query.state.data) ? false : 5000),
  }, getQueryClient());
  const code = result?.verificationCode ?? null;
  const verified = React.useRef(onVerified);
  React.useEffect(() => { verified.current = onVerified; });
  // 只在拿到验证码的那一次回填，用户之后改了也不再覆盖
  React.useEffect(() => { if (code) verified.current(code); }, [code]);

  if (enabled !== true) return null;

  const start = async (): Promise<void> => {
    const invalid = emailErrorKey(email);
    setErrorKey(invalid);
    if (invalid !== null) return;
    setStarting(true);
    try {
      const res = await startMailVerify(email, scene);
      if (res.success && res.address && res.token) setTicket({ address: res.address, token: res.token });
      else setErrorKey(START_ERRORS[res.code ?? ''] ?? 'auth.mailVerify.failed');
    } catch {
      setErrorKey('auth.mailVerify.failed');
    } finally {
      setStarting(false);
    }
  };
  const copy = (value: string): void => void Clipboard.setStringAsync(value).then(() => setCopied(value));

  if (code) return <InlineNotice testID="mail-verify-done" tone="success" message={t('auth.mailVerify.done')} />;

  return (
    <View style={{ gap: theme.space('space_2') }}>
      {ticket === null || result?.expired ? (
        <>
          {result?.expired ? <InlineNotice testID="mail-verify-expired" tone="warning" message={t('auth.codeExpired')} /> : null}
          <Button testID="mail-verify-start" label={t('auth.mailVerify.start')} variant="link" size="small" loading={starting} onPress={() => void start()} />
        </>
      ) : (
        <>
          <Text testID="mail-verify-steps" role="caption" colorToken="text-secondary">{t('auth.mailVerify.steps', { email })}</Text>
          <Text role="body">{t('auth.mailVerify.to', { address: ticket.address })}</Text>
          <Button testID="mail-verify-copy-to" label={t(copied === ticket.address ? 'date.copied' : 'auth.mailVerify.copyTo')} variant="secondary" size="small" onPress={() => copy(ticket.address)} />
          <Text role="body">{t('auth.mailVerify.subject', { token: ticket.token })}</Text>
          <Button testID="mail-verify-copy-subject" label={t(copied === ticket.token ? 'date.copied' : 'auth.mailVerify.copySubject')} variant="secondary" size="small" onPress={() => copy(ticket.token)} />
          <Text role="caption" colorToken="text-muted">{t('auth.mailVerify.wait')}</Text>
        </>
      )}
      {errorKey !== null ? <InlineNotice testID="mail-verify-error" tone="warning" message={t(errorKey)} /> : null}
    </View>
  );
}
