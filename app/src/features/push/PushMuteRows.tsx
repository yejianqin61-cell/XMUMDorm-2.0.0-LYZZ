/** 设置里的推送类别开关（issue 227）：关掉只是不推，站内消息照常。取不到偏好就整段不显示。 */
import * as React from 'react';
import { View } from 'react-native';

import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { getPushPreferences, setPushMuted } from '../../../../shared/api/push';

const ROWS: readonly { category: string; label: MessageKey }[] = [
  { category: 'chat', label: 'push.mute.chat' },
  { category: 'errand', label: 'push.mute.errand' },
  { category: 'activity', label: 'push.mute.activity' },
  { category: 'class', label: 'push.mute.class' },
];

export function PushMuteRows(): React.ReactElement | null {
  const { t } = useI18n();
  const theme = useTheme();
  const session = useSession();
  const [muted, setMuted] = React.useState<readonly string[] | null>(null);

  React.useEffect(() => {
    let alive = true;
    setMuted(null);
    if (session.isSignedIn) {
      void (async () => {
        try {
          const data = (await getPushPreferences()) as { muted?: unknown } | null;
          if (alive && Array.isArray(data?.muted)) setMuted(data.muted as string[]);
        } catch { /* 附加设置：取不到不显示 */ }
      })();
    }
    return () => { alive = false; };
  }, [session.isSignedIn]);

  if (muted === null) return null;

  const change = async (category: string, on: boolean): Promise<void> => {
    const before = muted;
    setMuted(on ? muted.filter((item) => item !== category) : [...muted, category]);
    try { await setPushMuted(category, !on); } catch { setMuted(before); }
  };

  return <View testID="push-mutes" style={{ gap: theme.space('space_1') }}>
    <Text role="label" colorToken="text-secondary">{t('push.mute.title')}</Text>
    {ROWS.map((row) => <Switch key={row.category} testID={`push-mute-${row.category}`} label={t(row.label)}
      value={!muted.includes(row.category)} onValueChange={(on) => void change(row.category, on)} />)}
  </View>;
}
