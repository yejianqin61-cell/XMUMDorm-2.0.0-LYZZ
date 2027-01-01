/**
 * 注册（`A-03`，issue 161）—— 两步：① 校内邮箱 + 验证码 ② 用户名 + 密码。
 * 规格与线框：`docs/specs/账号/注册.md`。
 *
 * 两步各是一张 `K01 Form`（宪法 9.2：表单走同一套框架），已填的值由本页持有，
 * 来回切换不丢；密码除外的字段另有框架草稿。服务端按 `code` 把失败指到具体字段。
 */

import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { CountdownButton } from '@/components/ui/CountdownButton';
import { Form, useForm, type FormLabels } from '@/components/ui/Form';
import type { FormFieldDescriptor } from '@/components/ui/FormField';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Input } from '@/components/ui/Input';
import { OtpInput } from '@/components/ui/OtpInput';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { toAppError } from '@/i18n/toAppError';
import { sendVerificationCode, verifyRegisterCode } from '../../../../shared/api/auth';
import { useSession } from '@/features/auth/session';
import { takeAfterLogin } from './afterLogin';
import { Captcha, useCaptcha } from './Captcha';
import { MailVerify } from './MailVerify';
import {
  CODE_LENGTH,
  MIN_PASSWORD_LENGTH,
  codeErrorKey,
  completeCampusEmail,
  emailErrorKey,
  passwordErrorKey,
  registerBody,
  revealDevCode,
  serverFieldError,
  type ServerFieldError,
} from './register';

type Draft = { email: string; code: string; username: string; password: string };

export function RegisterScreen(): React.ReactElement {
  const router = useRouter();
  const session = useSession();
  const [step, setStep] = React.useState<1 | 2>(1);
  const [serverError, setServerError] = React.useState<ServerFieldError | null>(null);
  const draft = React.useRef<Draft>({ email: '', code: '', username: '', password: '' });

  // 进来时就已登录 → 回首页（注册成功引起的登录不走这里）
  const enteredSignedIn = React.useRef(session.status === 'signedIn');
  React.useEffect(() => {
    if (enteredSignedIn.current) router.replace('/(tabs)');
  }, [router]);

  // 中途放弃注册：待续的动作作废（去登录页则带过去）
  const keepResume = React.useRef(false);
  React.useEffect(() => () => { if (!keepResume.current) takeAfterLogin(); }, []);

  const finish = React.useCallback(() => {
    const resume = takeAfterLogin();
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
    resume?.();
  }, [router]);

  const Step = step === 1 ? EmailStep : AccountStep;
  return (
    <Step
      draft={draft}
      serverError={serverError}
      setServerError={setServerError}
      goTo={setStep}
      onRegistered={finish}
      toLogin={() => {
        keepResume.current = true;
        router.replace('/login');
      }}
    />
  );
}

type StepProps = {
  draft: React.MutableRefObject<Draft>;
  serverError: ServerFieldError | null;
  setServerError: (next: ServerFieldError | null) => void;
  goTo: (step: 1 | 2) => void;
  onRegistered: () => void;
  toLogin: () => void;
};

function useFormLabels(submit: string, cancel?: string): FormLabels {
  const { t } = useI18n();
  return {
    submit,
    cancel,
    errorSummaryTitle: t('form.summary.title'),
    leaveTitle: t('form.leave.title'),
    leaveBody: t('form.leave.body'),
    leaveConfirm: t('form.leave.confirm'),
    leaveCancel: t('form.leave.cancel'),
  };
}

function EmailStep({ draft, serverError, setServerError, goTo, toLogin }: StepProps): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const email = React.useRef(draft.current.email);
  const [devCode, setDevCode] = React.useState<string | null>(null);
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [sendNotice, setSendNotice] = React.useState<'auth.sendFailed' | 'auth.sendLimit' | null>(null);

  const captcha = useCaptcha();
  const { token: captchaToken, reset: resetCaptcha } = captcha;

  const onSendCode = React.useCallback(async () => {
    setSendNotice(null);
    setServerError(null);
    if (emailErrorKey(email.current) !== null) {
      // 邮箱不合法就别打扰服务端
      setSendNotice('auth.sendFailed');
      return;
    }
    try {
      const to = completeCampusEmail(email.current);
      const result = (await sendVerificationCode(to, captchaToken)) as { success: boolean; code?: string };
      if (!result.success) {
        setSendNotice(result.code === 'SEND_LIMIT' ? 'auth.sendLimit' : 'auth.sendFailed');
        return;
      }
      setSentTo(to);
      setDevCode(revealDevCode(result));
    } catch {
      setSendNotice('auth.sendFailed');
    } finally {
      resetCaptcha();
    }
  }, [captchaToken, resetCaptcha, setServerError]);

  const fields: readonly FormFieldDescriptor[] = [
    {
      kind: 'custom',
      name: 'email',
      labelKey: 'auth.email',
      required: true,
      validate: (value) => emailErrorKey(String(value ?? '')) ?? undefined,
      render: ({ value, onChange, disabled, errorText }) => (
        <Input
          testID="register-email"
          label={t('auth.email')}
          value={String(value ?? '')}
          kind="email"
          required
          clearable
          clearLabel={t('action.clear')}
          disabled={disabled}
          errorText={serverError?.field === 'email' ? t(serverError.key) : errorText}
          onBlur={() => {
            const full = completeCampusEmail(email.current);
            if (full === email.current) return;
            email.current = full;
            draft.current.email = full;
            onChange(full);
          }}
          onChangeText={(next) => {
            email.current = next;
            draft.current.email = next;
            if (serverError?.field === 'email') setServerError(null);
            onChange(next);
          }}
        />
      ),
    },
    {
      kind: 'custom',
      name: 'sendCode',
      labelKey: 'auth.sendCode',
      neverDraft: true,
      render: () => (
        <View style={{ gap: theme.space('space_2') }}>
          <Text role="caption" colorToken="text-muted">{t('auth.emailHint')}</Text>
          <Captcha captcha={captcha} />
          <CountdownButton
            testID="register-send-code"
            disabled={!captcha.ready}
            label={t('auth.sendCode')}
            formatCountdown={(n) => t('auth.resendIn', { n })}
            onPress={onSendCode}
          />
          {sendNotice ? <InlineNotice testID="register-send-failed" tone="warning" message={t(sendNotice)} /> : null}
          {sentTo !== null ? <InlineNotice testID="register-code-sent" tone="info" message={t('auth.codeSentTo', { email: sentTo })} /> : null}
          {devCode !== null ? <InlineNotice testID="register-dev-code" tone="info" message={t('auth.devCode', { code: devCode })} /> : null}
        </View>
      ),
    },
    {
      kind: 'custom',
      name: 'code',
      labelKey: 'auth.code',
      required: true,
      validate: (value) => codeErrorKey(String(value ?? '')) ?? undefined,
      render: ({ value, onChange, disabled, errorText }) => (
        <OtpInput
          testID="register-code"
          label={t('auth.code')}
          value={String(value ?? '')}
          length={CODE_LENGTH}
          disabled={disabled}
          errorText={serverError?.field === 'code' ? t(serverError.key) : errorText}
          onChangeText={(next) => {
            draft.current.code = next;
            if (serverError?.field === 'code') setServerError(null);
            onChange(next);
          }}
        />
      ),
    },
  ];

  const form = useForm({
    formId: 'auth:register-email',
    fields,
    initialValues: { email: draft.current.email, code: draft.current.code },
    skipDraftRestore: draft.current.email !== '',
    onSubmit: async (values) => {
      setServerError(null);
      draft.current.email = completeCampusEmail(values.email);
      draft.current.code = String(values.code ?? '');
      let result: { success: boolean; code?: string };
      try {
        result = await verifyRegisterCode(draft.current.email, draft.current.code.trim());
      } catch (error) {
        throw toAppError(error);
      }
      if (result.success) return;
      const failed = serverFieldError(result.code);
      if (!failed) throw { kind: 'server' };
      throw { fieldErrorKeys: { [failed.field]: failed.key } };
    },
  });

  // 恢复草稿时不经过 onChangeText，这里补上，否则框里有邮箱却发不出验证码
  React.useEffect(() => { email.current = String(form.values.email ?? ''); }, [form.values.email]);
  const mail = completeCampusEmail(form.values.email);

  return (
    <Form
      testID="register-form"
      form={form}
      sections={[{ title: 'auth.register.step1', fields }]}
      labels={useFormLabels(t('auth.register.next'), t('auth.register.toLogin'))}
      semantic="action"
      preview={
        <MailVerify
          key={mail}
          email={mail}
          scene="register"
          onVerified={(code) => {
            setServerError(null);
            form.setValue('code', code);
          }}
        />
      }
      onSettled={() => goTo(2)}
      onCancel={toLogin}
      onRetrySubmit={() => void form.submit()}
    />
  );
}

function AccountStep({ draft, serverError, setServerError, goTo, onRegistered }: StepProps): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  const [password, setPassword] = React.useState(draft.current.password);
  const [show, setShow] = React.useState(false);

  const fields: readonly FormFieldDescriptor[] = [
    {
      kind: 'custom',
      name: 'username',
      labelKey: 'auth.username',
      required: true,
      render: ({ value, onChange, disabled, errorText }) => (
        <Input
          testID="register-username"
          label={t('auth.username')}
          value={String(value ?? '')}
          required
          maxLength={40}
          disabled={disabled}
          errorText={serverError?.field === 'username' ? t(serverError.key) : errorText}
          onChangeText={(next) => {
            draft.current.username = next;
            if (serverError?.field === 'username') setServerError(null);
            onChange(next);
          }}
        />
      ),
    },
    {
      kind: 'custom',
      name: 'password',
      labelKey: 'auth.password',
      required: true,
      neverDraft: true,
      validate: (value) => passwordErrorKey(String(value ?? '')) ?? undefined,
      render: ({ value, onChange, disabled, errorText }) => (
        <View style={{ gap: theme.space('space_1') }}>
          <Input
            testID="register-password"
            label={t('auth.password')}
            value={String(value ?? '')}
            kind={show ? 'text' : 'password'}
            required
            disabled={disabled}
            errorText={errorText}
            onChangeText={(next) => {
              draft.current.password = next;
              setPassword(next);
              onChange(next);
            }}
          />
          <Button
            testID="register-toggle-password"
            label={t(show ? 'auth.hidePassword' : 'auth.showPassword')}
            variant="link"
            size="small"
            onPress={() => setShow((shown) => !shown)}
          />
          <Text testID="register-password-rule" role="caption" colorToken={password.length >= MIN_PASSWORD_LENGTH ? 'text-brand' : 'text-muted'}>
            {t(password.length >= MIN_PASSWORD_LENGTH ? 'auth.passwordOk' : 'auth.passwordShort')}
          </Text>
        </View>
      ),
    },
  ];

  const form = useForm({
    formId: 'auth:register',
    fields,
    initialValues: { username: draft.current.username, password: draft.current.password },
    skipDraftRestore: draft.current.username !== '',
    onSubmit: async (values) => {
      setServerError(null);
      const result = await session.register(registerBody({
        email: draft.current.email,
        code: draft.current.code,
        username: String(values.username ?? ''),
        password: String(values.password ?? ''),
      }));
      if (result.ok) return;
      const failed = serverFieldError(result.code);
      if (!failed) throw result.error;
      // 邮箱 / 验证码的问题回第 1 步改，用户名和密码保留
      if (failed.field !== 'username') {
        setServerError(failed);
        draft.current.code = '';
        goTo(1);
      }
      throw { fieldErrorKeys: { [failed.field]: failed.key } };
    },
  });

  return (
    <Form
      testID="register-form"
      form={form}
      sections={[{ title: 'auth.register.step2', fields }]}
      labels={useFormLabels(t('auth.register'))}
      semantic="action"
      preview={
        <View style={{ gap: theme.space('space_2') }}>
          <Text testID="register-verified-email" role="caption" colorToken="text-secondary">{draft.current.email}</Text>
          <Text role="caption" colorToken="text-muted">{t('auth.register.agree')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Button testID="register-terms" label={t('auth.terms')} variant="link" size="small" onPress={() => router.push('/me/legal/terms')} />
            <Button testID="register-privacy" label={t('auth.privacy')} variant="link" size="small" onPress={() => router.push('/me/legal/privacy')} />
          </View>
          <Button testID="register-back" label={t('auth.register.back')} variant="ghost" onPress={() => goTo(1)} />
        </View>
      }
      onSettled={onRegistered}
      onRetrySubmit={() => void form.submit()}
    />
  );
}
