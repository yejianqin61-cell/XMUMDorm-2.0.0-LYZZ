/**
 * 注销账号（issue 208，AC-01…AC-03）。规则见 docs/specs/账号/注销与数据处置.md。
 *
 * ⛔ 带业务码的 401/403（密码错误、角色不可注销）不能走会话失效逻辑，否则输错密码就被登出。
 * 能否注销查不到时不放行提交。
 */
import { formatWhen } from '@/shared/time';
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Input } from '@/components/ui/Input';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { useSession } from '@/features/auth/session';
import { getDeletionStatus, requestAccountDeletion } from '../../../../shared/api/users';

type Blocker = { code: string; message: string };
type Check = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; eligible: boolean; blockers: Blocker[] };
type ApiError = { status?: number; body?: { code?: string; message?: string } | null };

export function AccountDeletionScreen(): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  const [check, setCheck] = React.useState<Check>({ state: 'loading' });
  const [step, setStep] = React.useState<'explain' | 'password' | 'done'>('explain');
  const [deleteContent, setDeleteContent] = React.useState(false);
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState<string>();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [scheduledAt, setScheduledAt] = React.useState<string | null>(null);
  const { isSignedIn, handleAuthFailure, logout } = session;

  const load = React.useCallback(async () => {
    setCheck({ state: 'loading' });
    try {
      const data = await getDeletionStatus();
      if (typeof data?.eligible !== 'boolean') throw new Error('Invalid deletion status');
      setCheck({ state: 'ready', eligible: data.eligible, blockers: data.blockers ?? [] });
    } catch (error) {
      await handleAuthFailure(error);
      setCheck({ state: 'failed' });
    }
  }, [handleAuthFailure]);

  React.useEffect(() => {
    if (isSignedIn && step !== 'done') void load();
    // 只在登录态变化时查一次；进入结果页后登出不能触发重查
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  const submit = async (): Promise<void> => {
    if (busy) return;
    if (password === '') {
      setPasswordError(t('form.error.required'));
      return;
    }
    setBusy(true);
    setPasswordError(undefined);
    setSubmitError(null);
    try {
      const data = await requestAccountDeletion({ password, deleteContent });
      setScheduledAt(typeof data?.scheduled_at === 'string' ? data.scheduled_at : null);
      setStep('done');
      setPassword('');
      await logout();
    } catch (error) {
      const { body } = (error ?? {}) as ApiError;
      if (body?.code === 'WRONG_PASSWORD') setPasswordError(t('me.deletion.wrongPassword'));
      else if (body?.code) setSubmitError(body.message ?? t('me.deletion.failed'));
      else {
        await handleAuthFailure(error);
        setSubmitError(t('me.deletion.failed'));
      }
    } finally {
      setBusy(false);
    }
  };

  const paragraph = (text: string) => (
    <Text role="body" colorToken="text-secondary">
      {text}
    </Text>
  );

  let content: React.ReactNode;
  if (step === 'done') {
    content = (
      <>
        <Text testID="deletion-done" role="headline" emphasis="strong" colorToken="text-primary">
          {scheduledAt ? t('me.deletion.done', { date: formatWhen(scheduledAt, locale, { dateOnly: true }) }) : t('me.deletion.doneNoDate')}
        </Text>
        {paragraph(t('me.deletion.done.signedOut'))}
        <Button testID="deletion-home" label={t('me.deletion.home')} variant="primary" fullWidth onPress={() => router.replace('/(tabs)' as never)} />
      </>
    );
  } else if (!isSignedIn) {
    content = (
      <>
        {paragraph(t('me.deletion.signin'))}
        <Button testID="deletion-login" label={t('auth.login')} variant="primary" fullWidth onPress={() => router.push('/login')} />
      </>
    );
  } else if (check.state === 'loading') {
    content = <LoadingState testID="deletion-loading" variant="skeleton" rows={4} />;
  } else if (check.state === 'failed') {
    content = (
      <InlineNotice testID="deletion-check-failed" tone="danger" message={t('me.deletion.checkFailed')} actionLabel={t('action.retry')} onAction={() => void load()} />
    );
  } else if (step === 'explain') {
    content = (
      <>
        <SectionHeader title={t('me.deletion.removed.title')} />
        {paragraph(t('me.deletion.removed'))}
        <SectionHeader title={t('me.deletion.kept.title')} />
        {paragraph(t('me.deletion.kept'))}
        {paragraph(t('me.deletion.cooling'))}
        <Checkbox
          testID="deletion-content"
          label={t('me.deletion.alsoContent')}
          state={deleteContent ? 'checked' : 'unchecked'}
          onPress={() => setDeleteContent((value) => !value)}
        />
        {check.blockers.map((blocker) => (
          <InlineNotice key={blocker.code} testID={`deletion-blocker-${blocker.code}`} tone="warning" message={blocker.message} />
        ))}
        <Button testID="deletion-continue" label={t('me.deletion.continue')} variant="primary" fullWidth disabled={!check.eligible} onPress={() => setStep('password')} />
      </>
    );
  } else {
    content = (
      <>
        {paragraph(t('me.deletion.confirmHint'))}
        <Input
          testID="deletion-password"
          label={t('auth.password')}
          kind="password"
          value={password}
          onChangeText={setPassword}
          errorText={passwordError}
          required
        />
        {submitError ? <InlineNotice testID="deletion-error" tone="danger" message={submitError} /> : null}
        <Button testID="deletion-submit" label={t('me.deletion.submit')} variant="danger" fullWidth loading={busy} onPress={() => void submit()} />
        <Button testID="deletion-back" label={t('action.back')} variant="secondary" fullWidth disabled={busy} onPress={() => setStep('explain')} />
      </>
    );
  }

  return (
    <Screen testID="screen-me-deletion" titleKey="me.deletion.title" bottomMode="none">
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>{content}</View>
      </ScrollView>
    </Screen>
  );
}
