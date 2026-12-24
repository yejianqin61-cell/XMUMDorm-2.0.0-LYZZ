/**
 * 活动详情的「提醒我」（原生推送 spec §4.5）：默认关闭，报名截止前 24 小时提醒一次。
 * 已报名、距截止不足 24 小时、服务端还不支持时都不显示。
 */
import * as React from 'react';

import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { useI18n } from '@/i18n';
import { getActivityRegistrationStatus, setActivityReminder } from '../../../../shared/api/clubs';

export function ActivityReminderSwitch({ activityId, registered }: { activityId: number; registered: boolean }): React.ReactElement | null {
  const { t } = useI18n();
  const [reminding, setReminding] = React.useState<boolean | null>(null);
  const [failed, setFailed] = React.useState(false);
  const busy = React.useRef(false);

  React.useEffect(() => {
    let active = true;
    setReminding(null);
    setFailed(false);
    void (async () => {
      try {
        const data = (await getActivityRegistrationStatus(activityId)) as { reminding?: unknown; deadline?: unknown } | null;
        const deadline = typeof data?.deadline === 'string' ? Date.parse(data.deadline) : NaN;
        if (active && typeof data?.reminding === 'boolean' && deadline - Date.now() > 86_400_000) setReminding(data.reminding);
      } catch {
        // 附加功能：取不到就不显示，报名按钮照常
      }
    })();
    return () => { active = false; };
  }, [activityId]);

  if (registered || reminding === null) return null;

  const toggle = async (next: boolean): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    setReminding(next);
    try {
      await setActivityReminder(activityId, next);
    } catch {
      setReminding(!next);
      setFailed(true);
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <Switch testID="club-activity-remind" label={t('clubs.remindMe')} hint={t('clubs.remindHint')} value={reminding} onValueChange={(next) => void toggle(next)} />
      {failed ? <Text role="body" colorToken="text-danger">{t('clubs.remindFailed')}</Text> : null}
    </>
  );
}
