/**
 * 校方系统宿主页（`T-05` 内嵌浏览器 · 原型 `P18`）
 *
 * **这也是 R3 在真机上要观察的那个页面**（所有者 2026-10-02 裁决：形态已定，不做验证前置）：
 *   打开 → 学号登录 → 杀进程重启看会话是否保持 → 在 AC 的课表页触发读表 → 看回传的行。
 *
 * P1-14 在这一页补了三件：
 *   1. **会话探测**：每次加载 / 每次导航结束都问一次"这页是不是登录页"（有没有密码框），
 *      结果写进 `T-04` 的三态（⛔ 不猜登录 URL，见 `schoolSession.ts` 的说明）；
 *   2. **工具栏的「读取本页课表」**（仅 AC）：命令式调 WebView 再注入一次读表脚本
 *      —— 用户多半是"先进到课表页、再点读表"，而注入只在文档结束时跑一次，靠不住；
 *   3. **读表结果如实回显**：读到几行 / 这一页没有表（`InlineNotice`），⛔ 不弹对话框。
 *
 * 两种打开方式（宪法 4.1.2-1）：
 *   `webview`  内嵌 —— **当前三个系统全部走这条**（所有者确认：学校所有系统都是学号登录）
 *   `external` 系统浏览器（**仅当该系统走 Google SSO**；当前无系统命中，为防御性分支）
 * 未知 id → 重定向回工具 Tab（⛔ 不留死路由、⛔ 不显示技术性文案）
 */
import { formatWhen } from '@/shared/time';
import * as React from 'react';
import { Linking, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { useI18n } from '@/i18n';
import { useTheme } from '@/design-system/theme';
import { extractScheduleFromMessage, toTabSeparated } from '@/features/tools/extractSchedule';
import { CheckinRoute } from '@/features/tools/CheckinRoute';
import { SystemHeader } from '@/features/tools/SystemHeader';
import {
  SchoolSystemWebView,
  type SchoolSystemWebViewHandle,
} from '@/features/tools/SchoolSystemWebView';
import {
  getSchoolSystem,
  resolveEmbedMode,
  type SchoolSystemId,
} from '@/features/tools/schoolSystems';
import { useSchoolSessions } from '@/features/tools/schoolSession';
import { useMailboxBadge } from '@/features/mailbox/useUnread';
import { MoodleWorkspaceHost, type MoodleWorkspaceHostLabels } from '@/features/tools/moodle/WorkspaceHost';
import { moodleStatusLabels } from '@/features/tools/moodle/statusLabels';
import { safeMoodleReadUrl } from '@/features/tools/moodle/detail';
import { clearMoodleReminders, replaceMoodleReminders } from '@/features/tools/reminders/native';

/** `PDF · 470 KB`：给人看的类型和大小，⛔ 不是 `application/pdf · 481280` */
export function fileLine(file: { name: string; mimeType: string | null; size: number | null }): string {
  const extension = /\.([a-z0-9]{2,5})$/i.exec(file.name)?.[1] ?? file.mimeType?.split('/')[1] ?? '';
  const size = file.size === null ? '' : file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`;
  return [extension.toUpperCase(), size].filter(Boolean).join(' · ');
}

export default function SchoolSystemScreen(): React.ReactElement {
  const params = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const theme = useTheme();
  const badge = useMailboxBadge();

  const system = getSchoolSystem(params.id as SchoolSystemId);
  const mode = system ? resolveEmbedMode(system) : 'webview';
  const sessions = useSchoolSessions();
  const webRef = React.useRef<SchoolSystemWebViewHandle>(null);

  /** `null` = 还没读过；`rows` 为空 = 这一页没有表 */
  const [schedule, setSchedule] = React.useState<{ rowCount: number; text: string } | null>(null);
  /** 自动读表在**每一页**都会跑（含登录页、错误页）→「没读到」只在用户亲手点了读表时才说，⛔ 不对自动读表报空 */
  const manualRead = React.useRef(false);

  // 降级为系统浏览器：副作用放 effect 里，⛔ 不在渲染期调 Linking
  React.useEffect(() => {
    if (system && mode === 'external') {
      void Linking.openURL(system.startUrl);
    }
  }, [system, mode]);

  const moodleLabels = React.useMemo<MoodleWorkspaceHostLabels>(() => {
    const status = moodleStatusLabels(t);
    return {
      firstLogin: t('tools.moodle.firstLogin'), login: t('tools.moodle.login'),
      sync: t('tools.moodle.sync'), cancel: t('tools.moodle.cancel'),
      confirmSelection: t('tools.moodle.confirmSelection'), chooseCourses: t('tools.moodle.chooseCourses'),
      empty: t('tools.moodle.empty'),
      original: t('tools.moodle.original'), unknownSection: t('tools.moodle.unknownSection'),
      maintenance: t('tools.moodle.maintenance'),
      offline: t('tools.moodle.offline'),
      phase: status.phase,
      connection: (value, savedAt) => [
        value === 'online' ? '' : t(value === 'updating' ? 'tools.moodle.connection.updating' : value === 'connecting'
          ? 'tools.moodle.connection.connecting' : 'tools.moodle.connection.signedOut'),
        savedAt === null ? '' : t('tools.moodle.connection.savedAt', { time: formatWhen(savedAt, locale) }),
      ].filter(Boolean).join(' · '),
      failure: status.failure,
      moduleType: status.moduleType, back: t('action.back'),
      clear: t('tools.moodle.clear'), backToNative: t('tools.moodle.backToNative'),
      otherEvents: t('tools.moodle.otherEvents'),
      eventType: status.eventType,
      actionableStatus: status.actionableStatus,
      deadlineBucket: status.deadlineBucket,
      detailStatus: status.detailStatus, reminderStatus: (value) => {
        if (value === 'planned') return t('tools.moodle.reminders.planned');
        if (value === 'partial') return t('tools.moodle.reminders.partial');
        if (value === 'denied') return t('tools.moodle.reminders.denied');
        if (value === 'stale') return t('tools.moodle.reminders.stale');
        if (value === 'cleared') return t('tools.moodle.reminders.cleared');
        if (value === 'failed') return t('tools.moodle.reminders.failed');
        return t('tools.moodle.reminders.unavailable');
      },
      locked: t('tools.moodle.locked'), fileUnknown: t('tools.moodle.fileUnknown'),
      fileMetadata: (file) => fileLine(file),
      submissionStatus: status.submissionStatus, gradingStatus: status.gradingStatus,
      formatTime: (value) => formatWhen(value, locale, { clock: true }),
    };
  }, [t, locale]);

  const openMoodleOriginal = React.useCallback((url: string) => {
    const safe = safeMoodleReadUrl(url) ?? safeMoodleReadUrl(url, true);
    if (safe) void Linking.openURL(safe);
  }, []);

  if (!system) {
    return <Redirect href="/tools" />;
  }

  // 签到页常驻在根布局（issue 183）
  if (system.id === 'checkin' && mode === 'webview') return <CheckinRoute />;

  const close = () => router.back();
  const isScheduleSystem = system.id === 'ac';

  return (
    <Screen
      testID={`screen-school-system-${system.id}`}
      titleKey="screen.tools"
      bottomMode="own"
      {...badge}
    >
      <SystemHeader titleKey={system.titleKey} closeTestID="school-system-close" onClose={close}>
        {/* 只在课表系统上给这个动作（其余系统没有表可读） */}
        {isScheduleSystem && mode === 'webview' ? (
          <Button
            testID="school-read-schedule"
            label={t('tools.readSchedule')}
            variant="link"
            size="small"
            onPress={() => { manualRead.current = true; webRef.current?.readSchedule(); }}
          />
        ) : null}
      </SystemHeader>

      {/* 读表结果如实回显（⛔ 不弹对话框；成功不弹、失败也说清是哪一种） */}
      {schedule !== null ? (
        <View style={{ paddingHorizontal: theme.space('space_4') }}>
          <InlineNotice
            testID="school-schedule-notice"
            tone={schedule.rowCount > 1 ? 'success' : 'warning'}
            message={
              schedule.rowCount > 1
                ? t('tools.schedule.scraped', { rows: schedule.rowCount })
                : t('tools.schedule.none')
            }
            /* 读到了就顺手给"去确认"——T-03 的父页正是本页（页面清单 `T-03` 父 = `T-02`/`T-05`） */
            actionLabel={schedule.rowCount > 1 ? t('import.title') : undefined}
            onAction={
              schedule.rowCount > 1
                ? () =>
                    router.push({
                      pathname: '/tools/schedule-import',
                      params: { text: schedule.text },
                    })
                : undefined
            }
          />
        </View>
      ) : null}

      {system.id === 'moodle' ? (
        <View testID="webview-moodle" style={{ flex: 1 }}>
          <MoodleWorkspaceHost labels={moodleLabels} onOpenOriginal={openMoodleOriginal}
            onOpenLink={(url) => { if (/^https:\/\//.test(url)) void Linking.openURL(url); }}
            onReminderPlan={async (plan) => replaceMoodleReminders(plan, {
              title: t('tools.reminders.moodle.title'), body: t('tools.reminders.moodle.body'),
            })}
            onClearReminders={clearMoodleReminders}
            onSessionProbe={(probe) => { void sessions.markProbe('moodle', probe); }} />
        </View>
      ) : mode === 'webview' ? (
        <SchoolSystemWebView
          ref={webRef}
          testID={`webview-${system.id}`}
          system={system}
          scrapeSchedule={isScheduleSystem}
          onSessionProbe={(probe) => {
            // 写进 T-04 的三态；⛔ 这里不判"要不要清令牌"——校方会话与我们无关
            void sessions.markProbe(system.id, probe);
          }}
          onScheduleMessage={(raw) => {
            const extracted = extractScheduleFromMessage(raw);
            const found = !!extracted && extracted.rows.length > 1;
            if (!found && !manualRead.current) return;
            manualRead.current = false;
            // 行 → 制表符文本（给 `T-03` 的预览接口用；⛔ 不在本页解析课程）
            setSchedule(
              extracted && extracted.rows.length > 1
                ? { rowCount: extracted.rows.length, text: toTabSeparated(extracted.rows) }
                : { rowCount: extracted ? extracted.rows.length : 0, text: '' }
            );
          }}
        />
      ) : null}
    </Screen>
  );
}
