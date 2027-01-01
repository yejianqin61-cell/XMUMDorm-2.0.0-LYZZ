/**
 * 登录页：用户确认的双层曲面布局；提交仍沿用 P1-13 的会话与安全令牌链路。
 * 布局见 docs/archive/app/task/login-curve-ui/00-实施计划.md。
 */

import { formatWhen } from '@/shared/time';
import * as React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';

import { useTheme } from '@/design-system/theme';
import { I18nProvider, useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { Button } from '@/components/ui/Button';
import { ErrorSummary } from '@/components/ui/ErrorSummary';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Input } from '@/components/ui/Input';
import { IconButton } from '@/components/ui/IconButton';
import { useSession } from '@/features/auth/session';
import { takeAfterLogin } from '@/features/auth/afterLogin';
import { Captcha, useCaptcha } from '@/features/auth/Captcha';
import { LoginLayout } from '@/features/auth/LoginLayout';
import { restoreAccount } from '../../../shared/api/auth';

export default function LoginScreen(): React.ReactElement {
  // 登录入口统一英文；子树内的错误摘要和共享控件使用同一语言，退出后不影响 App 设置。
  return (
    <I18nProvider locale="en">
      <LoginContent />
    </I18nProvider>
  );
}

function LoginContent(): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const inputAccessibilityCopy = {
    required: t('form.required'),
    separator: t('form.labelSeparator'),
  };
  const session = useSession();

  // 没登录就离开：待续的动作作废（去注册不算离开，动作带过去）
  const keepResume = React.useRef(false);
  React.useEffect(() => () => { if (!keepResume.current) takeAfterLogin(); }, []);

  const [identifier, setIdentifier] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  /** 错误直接存 `AppError`：`K04` 会用 `toErrorCopy` 渲染三段文案（⛔ 页面不写文案） */
  const [error, setError] = React.useState<AppError | null>(null);
  const [identifierError, setIdentifierError] = React.useState<
    string | undefined
  >(undefined);

  /** 注销冷静期：登录被拒时给出「恢复账号」（issue 208，AC-04） */
  const [pendingDeletionAt, setPendingDeletionAt] = React.useState<string | null>(null);

  // 多次输错或全站被攻击时，后端才要求
  const [needCaptcha, setNeedCaptcha] = React.useState(false);
  const captcha = useCaptcha();

  const restore = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    const id = identifier.trim();
    try {
      const restored = await restoreAccount(
        { ...(id.includes('@') ? { email: id, username: undefined } : { username: id, email: undefined }), password, captcha_token: captcha.token || undefined }
      ).finally(captcha.reset);
      if (restored.code === 'CAPTCHA') {
        setNeedCaptcha(true);
        setSubmitting(false);
        return;
      }
      if (!restored.success) throw new Error(restored.message);
      setPendingDeletionAt(null);
      setSubmitting(false);
      await submit(''); // 验证结果只能用一次
    } catch {
      setSubmitting(false);
      setError({ kind: 'service', target: t('auth.restore') });
    }
  };

  const submit = async (captchaToken = captcha.token): Promise<void> => {
    if (submitting) return; // 防重复提交
    if (identifier.trim() === '') {
      setIdentifierError(t('form.error.required'));
      return;
    }
    setIdentifierError(undefined);
    setSubmitting(true);
    setError(null);
    setPendingDeletionAt(null);
    const result = await (captchaToken ? session.login(identifier, password, captchaToken) : session.login(identifier, password));
    captcha.reset();
    setSubmitting(false);
    if (result.ok) {
      // 成功后**不弹对话框**（宪法 10.4）：直接回上一屏
      const resume = takeAfterLogin();
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)');
      resume?.();
      return;
    }
    if (result.code === 'CAPTCHA') {
      setNeedCaptcha(true);
      return;
    }
    if (result.pendingDeletionAt) {
      setPendingDeletionAt(result.pendingDeletionAt);
      return;
    }
    setError({ ...result.error, target: t('auth.login') });
  };

  return (
    <LoginLayout>
      <ErrorSummary
        testID="login-summary"
        title={t('auth.failed')}
        formError={error}
      />

      {pendingDeletionAt ? (
        <InlineNotice
          testID="login-pending-deletion"
          tone="warning"
          message={t('auth.pendingDeletion', { date: formatWhen(pendingDeletionAt, locale, { dateOnly: true }) })}
          actionLabel={t('auth.restore')}
          onAction={() => void restore()}
        />
      ) : null}

      {/* 会话过期被送到这里的（`A-01` 的门）：要说清**为什么**，⛔ 不是普通的"未登录" */}
      {session.status === 'expired' ? (
        <InlineNotice
          testID="login-expired"
          tone="warning"
          message={t('auth.expired')}
        />
      ) : null}

      <View style={{ gap: theme.space('space_4') }}>
        <Input
          testID="login-identifier"
          label={t('auth.identifier')}
          accessibilityCopy={inputAccessibilityCopy}
          value={identifier}
          onChangeText={setIdentifier}
          kind="email"
          errorText={identifierError}
          required
        />
        <Input
          testID="login-password"
          label={t('auth.password')}
          accessibilityCopy={inputAccessibilityCopy}
          value={password}
          onChangeText={setPassword}
          kind={showPassword ? 'text' : 'password'}
          autoCapitalize="none"
          suffix={
            <IconButton
              testID="login-toggle-password"
              Icon={showPassword ? EyeOff : Eye}
              accessibilityLabel={
                showPassword ? t('auth.hidePassword') : t('auth.showPassword')
              }
              onPress={() => setShowPassword((shown) => !shown)}
            />
          }
          required
        />
      </View>

      {needCaptcha ? (
        <View style={{ gap: theme.space('space_2') }}>
          <InlineNotice testID="login-captcha-needed" tone="warning" message={t('auth.captchaNeeded')} />
          <Captcha captcha={captcha} />
        </View>
      ) : null}

      <View style={{ gap: theme.space('space_3') }}>
        <Button
          testID="login-submit"
          label={t('auth.login')}
          variant="primary"
          loading={submitting}
          disabled={needCaptcha && !captcha.ready}
          fullWidth
          // 用户确认稿为平面蓝色 CTA；只在登录页覆盖默认硬偏移，不改变共享按钮。
          style={{
            borderWidth: 0,
            borderRightWidth: 0,
            borderBottomWidth: 0,
            minHeight: theme.touchTarget + theme.space('space_1'),
          }}
          onPress={() => {
            void submit();
          }}
        />
        {/* 页面清单：A-03/A-04 的入口就是 A-02（本页）—— ⛔ 不做"藏在设置里的注册" */}
        <Button
          testID="login-to-register"
          label={t('auth.toRegister')}
          variant="secondary"
          fullWidth
          style={{
            backgroundColor: theme.color['bg-canvas'].value,
            borderColor: theme.color['border-strong'].value,
            minHeight: theme.touchTarget + theme.space('space_1'),
          }}
          onPress={() => {
            keepResume.current = true;
            router.replace('/register');
          }}
        />
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
        }}
      >
        <Button
          testID="login-to-reset"
          label={t('auth.forgotPassword')}
          variant="link"
          size="small"
          onPress={() => router.push('/reset-password')}
        />
        <Button
          testID="login-terms"
          label={t('auth.terms')}
          variant="link"
          size="small"
          onPress={() => router.push('/me/legal/terms')}
        />
        <Button
          testID="login-privacy"
          label={t('auth.privacy')}
          variant="link"
          size="small"
          onPress={() => router.push('/me/legal/privacy')}
        />
      </View>
    </LoginLayout>
  );
}
