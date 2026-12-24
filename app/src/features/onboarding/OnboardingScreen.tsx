/**
 * 首次启动引导（issue 162；线框 `docs/specs/线框/波次3-5.md`）
 * 顺序：今天 → 登录 → 连校方系统 → 上课提醒（所有者 2026-12-25：先登录，课表才导得进来）。
 * 任一屏「跳过」即结束；通知权限**只**在最后一屏点「开启提醒」时请求。
 * 系统返回键不劫持（宪法 4.4.2）：按返回等于跳过。
 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { Screen } from '@/components/ui/Screen';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { useSession } from '@/features/auth/session';
import { notificationPermission } from '@/features/notifications/permissions';

type Row = { mark: string; title: string; detail: string };

function PreviewRow({ mark, title, detail }: Row): React.ReactElement {
  const theme = useTheme();
  return (
    <Surface rounded="radius_large" padding="space_4">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_4') }}>
        <View style={{ minWidth: theme.space('space_12') }}>
          <Text role="label" emphasis="strong" colorToken="text-brand">{mark}</Text>
        </View>
        <View style={{ flex: 1, gap: theme.space('space_1') }}>
          <Text role="body" emphasis="strong">{title}</Text>
          <Text role="caption" colorToken="text-secondary">{detail}</Text>
        </View>
      </View>
    </Surface>
  );
}

export function OnboardingScreen(): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [asking, setAsking] = React.useState(false);
  const signedIn = useSession().status === 'signedIn';

  // 登录屏：登录成功（从登录页返回）或本来就登录着 → 直接进下一屏
  React.useEffect(() => { if (step === 1 && signedIn) setStep(2); }, [step, signedIn]);

  // 结束后落在工具页：今日时间轴在那里，游客也能看到下一步
  const finish = React.useCallback(() => router.dismissTo('/tools' as never), [router]);

  const connect = () => {
    setStep(3); // 从校方系统返回后直接是最后一屏
    router.push({ pathname: '/system/[id]', params: { id: 'ac' } });
  };
  const enableReminders = async () => {
    setAsking(true);
    try {
      await notificationPermission.request();
    } finally {
      finish();
    }
  };

  const pages: { title: string; rows: Row[]; note?: string; primary: string; onPrimary: () => void;
    secondary?: string; onSecondary?: () => void }[] = [
    {
      title: t('onboarding.today.title'),
      rows: [
        { mark: '14:00', title: t('onboarding.sample.course'), detail: t('onboarding.today.courseDetail') },
        { mark: '23:59', title: t('onboarding.today.lab'), detail: t('onboarding.today.labDetail') },
        { mark: t('onboarding.today.now'), title: t('onboarding.today.checkin'), detail: t('onboarding.today.checkinDetail') },
        { mark: t('onboarding.today.today'), title: t('onboarding.today.todo'), detail: t('onboarding.today.todoDetail') },
      ],
      primary: t('onboarding.next'),
      onPrimary: () => setStep(1),
    },
    {
      title: t('onboarding.login.title'),
      rows: [
        { mark: t('onboarding.login.timetableMark'), title: t('onboarding.login.timetable'), detail: t('onboarding.login.timetableDetail') },
        { mark: t('onboarding.login.communityMark'), title: t('onboarding.login.community'), detail: t('onboarding.login.communityDetail') },
      ],
      primary: t('onboarding.login.action'),
      onPrimary: () => router.push('/login' as never),
      secondary: t('action.later'),
      onSecondary: () => setStep(2),
    },
    {
      title: t('onboarding.school.title'),
      rows: [
        { mark: 'AC', title: t('tools.system.ac'), detail: t('onboarding.school.acDetail') },
        { mark: 'Mo', title: t('tools.system.moodle'), detail: t('onboarding.school.moodleDetail') },
        { mark: t('onboarding.school.checkinMark'), title: t('tools.system.checkin'), detail: t('onboarding.school.checkinDetail') },
      ],
      note: t('onboarding.school.network'),
      primary: t('onboarding.school.connect'),
      onPrimary: connect,
      secondary: t('action.later'),
      onSecondary: () => setStep(3),
    },
    {
      title: t('onboarding.remind.title'),
      rows: [{ mark: '13:30', title: t('onboarding.sample.course'), detail: t('onboarding.remind.detail') }],
      note: t('onboarding.remind.note'),
      primary: t('push.enable'),
      onPrimary: () => void enableReminders(),
      secondary: t('onboarding.remind.no'),
      onSecondary: finish,
    },
  ];
  const page = pages[step]!;
  const gutter = theme.space('space_6');

  return (
    <Screen
      testID={`screen-onboarding-${step + 1}`}
      scroll
      header={
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: gutter }}>
          <View accessible accessibilityLabel={`${step + 1}/${pages.length}`} style={{ flexDirection: 'row', gap: theme.space('space_2') }}>
            {pages.map((_, index) => (
              <View key={index} style={{ width: theme.space('space_8'), height: theme.space('space_1'), borderRadius: theme.radius('radius_full'),
                backgroundColor: theme.color[index === step ? 'action-accent' : 'border-subtle'].value }} />
            ))}
          </View>
          <Button testID="onboarding-skip" variant="ghost" label={t('onboarding.skip')} onPress={finish} />
        </View>
      }
      footer={
        <View style={{ paddingHorizontal: gutter, paddingVertical: theme.space('space_4'), gap: theme.space('space_2') }}>
          <Button testID="onboarding-primary" size="large" fullWidth label={page.primary} loading={asking} onPress={page.onPrimary} />
          {page.secondary ? (
            <Button testID="onboarding-secondary" variant="link" fullWidth label={page.secondary} onPress={page.onSecondary} />
          ) : null}
        </View>
      }
    >
      <View style={{ paddingHorizontal: gutter, paddingTop: theme.space('space_6'), gap: theme.space('space_3') }}>
        <View style={{ paddingBottom: theme.space('space_3') }}>
          <Text role="title" emphasis="strong">{page.title}</Text>
        </View>
        {page.rows.map((row) => <PreviewRow key={row.title} {...row} />)}
        {page.note ? <Text role="caption" colorToken="text-secondary">{page.note}</Text> : null}
      </View>
    </Screen>
  );
}
