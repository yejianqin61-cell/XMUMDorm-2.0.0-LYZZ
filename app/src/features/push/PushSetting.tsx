/** 设置里的「消息推送」开关与消息页的一次性开启提示（原生推送 spec §4.1）。只有点了才请求权限。 */
import * as React from 'react';
import { Linking, View } from 'react-native';

import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListItem } from '@/components/ui/ListItem';
import { useViewerId } from '@/features/blocks/useViewerId';
import { readTokenSync, subscribeToken } from '@/features/auth/tokenStore';
import { useI18n } from '@/i18n';
import { disablePush, enablePush, pushSupported, readPushState, type EnableResult } from './registration';

function usePushSwitch() {
  const { locale } = useI18n();
  // 只看令牌：消息页在没有会话 Provider 的地方也会渲染
  const [signedIn, setSignedIn] = React.useState(() => readTokenSync() !== null);
  React.useEffect(() => subscribeToken((token) => setSignedIn(token !== null)), []);
  const viewerId = useViewerId(signedIn);
  const [on, setOn] = React.useState<boolean | null>(null);
  const [problem, setProblem] = React.useState<Exclude<EnableResult, 'on'> | null>(null);
  React.useEffect(() => {
    let alive = true;
    void readPushState().then((state) => { if (alive) setOn(viewerId !== null && state.ownerId === viewerId); });
    return () => { alive = false; };
  }, [viewerId]);
  const set = async (next: boolean) => {
    if (viewerId === null) return;
    setProblem(null);
    if (!next) { setOn(false); await disablePush(); return; }
    const result = await enablePush(viewerId, locale);
    setOn(result === 'on');
    if (result !== 'on') setProblem(result);
  };
  return { ready: viewerId !== null && on !== null, on: on === true, problem, set };
}

function Problem({ problem, retry }: { problem: Exclude<EnableResult, 'on'>; retry: () => void }): React.ReactElement {
  const { t } = useI18n();
  return problem === 'denied'
    ? <InlineNotice testID="push-denied" tone="warning" message={t('push.denied')} actionLabel={t('push.openSettings')} onAction={() => void Linking.openSettings()} />
    : <InlineNotice testID="push-failed" tone="warning" message={t('push.failed')} actionLabel={t('action.retry')} onAction={retry} />;
}

/** `children` 是分类开关：总开关打开后才显示。 */
export function PushSettingRow({ children }: { children?: React.ReactNode }): React.ReactElement | null {
  return pushSupported() ? <SettingRow>{children}</SettingRow> : null;
}

function SettingRow({ children }: { children?: React.ReactNode }): React.ReactElement | null {
  const { t } = useI18n();
  const push = usePushSwitch();
  if (!push.ready) return null;
  return <View>
    <ListItem testID="settings-push" title={t('push.title')} variant="toggle" toggle={{ value: push.on, onValueChange: (next) => void push.set(next) }} />
    {push.problem ? <Problem problem={push.problem} retry={() => void push.set(true)} /> : null}
    {push.on ? children : null}
  </View>;
}

/** 本次打开 App 点过「稍后」就不再出现 */
let dismissed = false;

export function PushPrompt(): React.ReactElement | null {
  return pushSupported() ? <Prompt /> : null;
}

function Prompt(): React.ReactElement | null {
  const { t } = useI18n();
  const push = usePushSwitch();
  const [hidden, setHidden] = React.useState(dismissed);
  if (!push.ready || push.on || hidden) return null;
  if (push.problem) return <Problem problem={push.problem} retry={() => void push.set(true)} />;
  return <View>
    <InlineNotice testID="push-prompt" tone="info" message={t('push.prompt')} actionLabel={t('push.enable')} onAction={() => void push.set(true)} />
    <ListItem testID="push-later" title={t('action.later')} variant="action" onPress={() => { dismissed = true; setHidden(true); }} />
  </View>;
}
