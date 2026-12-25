import * as React from 'react';
import { AppState, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { formatWhen } from '@/shared/time';
import { DayAgenda } from './DayAgenda';
import { addDaysYmd, clampWeek, currentTeachingWeek, FALLBACK_TOTAL_WEEKS, resolveSemesterContext, weekDateRange } from '../../../../shared/config/semesters';
import { getScheduleWeek } from '../../../../shared/api/schedule';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import { Pressable } from '@/components/ui/Pressable';
import { Screen, useScreenInsets } from '@/components/ui/Screen';
import { Surface } from '@/components/ui/Surface';
import { schoolClockMinutes } from './todaySummary';
import { Text } from '@/components/ui/Text';
import { IconButton } from '@/components/ui/IconButton';
import { useTheme } from '@/design-system/theme';
import { useSession } from '@/features/auth/session';
import { useMailboxBadge } from '@/features/mailbox/useUnread';
import { useI18n } from '@/i18n';
import { notificationPermission, type NotificationPermission } from '@/features/notifications/permissions';
import { refreshClassReminders } from './reminders/native';
import { CourseInfoSheet } from './CourseInfoSheet';
import { timetableIdentity } from './cacheIdentity';
import { shouldHighlightToday, todayWeekday, useTimetableWeek, type TimetableMeeting, type TimetableWeek } from './timetable'
import { focusCourseWeekday, focusMeeting } from './timetableFocus';
import { toToolsError } from './requestError';
import {
  FALLBACK_COURSE_ACCENT,
  visibleTimetableWeekdays,
  courseAccentMap,
  courseKey,
  weekdayTimetableWeek,
  type CourseAccent,
} from './timetableView';

export type TimetableRenderProps = {
  week: TimetableWeek;
  visibleWeekdays: readonly number[];
  getCourseAccent: (meeting: TimetableMeeting) => CourseAccent;
  highlightWeekday: number | null;
  onPressMeeting: (meeting: TimetableMeeting) => void;
  testID: string;
  /** 当前时间（学校时区的分钟数）；翻到别的周时为 `null` */
  nowMinutes: number | null;
  /** 今天是周几；翻到别的周时为 `null` */
  nowWeekday: number | null;
  /** 每列的日期；假期等查不到学期时为空 */
  dayNumbers: Readonly<Record<number, number>>;
};

let firstPermissionRequest: Promise<NotificationPermission> | null = null;
function requestFirstTimetablePermission(): Promise<NotificationPermission> {
  if (!firstPermissionRequest) {
    firstPermissionRequest = (async () => {
      const status = await notificationPermission.request();
      if (status !== 'unavailable') {
        // Storage failure must not hide the actual OS result.
        await AsyncStorage.setItem('@dorm:timetable-notification-requested', '1').catch(() => undefined);
      }
      return status;
    })().finally(() => { firstPermissionRequest = null; });
  }
  return firstPermissionRequest;
}

/** 翻周：第几周 + 日期范围；不在本周时给一个「回到本周」 */
function WeekSwitcher({ value, totalWeeks, current, range, onChange }: {
  value: number; totalWeeks: number; current: number | null; range: string; onChange: (value: number) => void;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  return <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
    <IconButton testID="timetable-prev" Icon={ChevronLeft} accessibilityLabel={t('timetable.prevWeek')} disabled={value <= 1}
      onPress={() => onChange(clampWeek(value - 1, totalWeeks))} />
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text testID="timetable-week-title" role="body" emphasis="strong" colorToken="text-primary" numberOfLines={1}>{t('timetable.weekLabel', { n: value })}</Text>
      {current !== null && current !== value
        ? <Button testID="timetable-back-current" label={t('timetable.backToCurrent')} variant="link" size="small" onPress={() => onChange(current)} />
        : range ? <Text role="caption" colorToken="text-secondary" numberOfLines={1}>{range}</Text> : null}
    </View>
    <IconButton testID="timetable-next" Icon={ChevronRight} accessibilityLabel={t('timetable.nextWeek')} disabled={value >= totalWeeks}
      onPress={() => onChange(clampWeek(value + 1, totalWeeks))} />
  </View>;
}

/** The navigation/UI owner supplies the existing P11 renderer with its extended inputs. */
export function TimetableScreen({ renderGrid, initialWeek = null, focusCourseCode = null, focusAt = null }: {
  renderGrid: (props: TimetableRenderProps) => React.ReactNode;
  /** 阶段C-03：通知/深链带进来的周次（非法由路由层过滤） */
  initialWeek?: number | null;
  /** 阶段C-03：要标出的课程码（只用于高亮那天，不选课、不弹详情） */
  focusCourseCode?: string | null;
  /** 从上课提醒点进来的那一节（`5-15:00`）：载入后直接打开它的弹窗 */
  focusAt?: string | null;
}): React.ReactElement {
  useSession();
  return <OwnedTimetableScreen key={timetableIdentity().epoch} renderGrid={renderGrid} initialWeek={initialWeek} focusCourseCode={focusCourseCode} focusAt={focusAt} />;
}

function OwnedTimetableScreen({ renderGrid, initialWeek, focusCourseCode, focusAt }: {
  renderGrid: (props: TimetableRenderProps) => React.ReactNode;
  initialWeek: number | null;
  focusCourseCode: string | null;
  focusAt: string | null;
}): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const router = useRouter();
  const badge = useMailboxBadge();
  const session = useSession();
  const [permission, setPermission] = React.useState<NotificationPermission | null>(null);
  const [reminderStatus, setReminderStatus] = React.useState<'partial' | 'failed' | 'stale' | null>(null);
  const mounted = React.useRef(true);
  const refreshReminders = React.useCallback(async () => {
    try {
      const result = await refreshClassReminders({ title: t('tools.reminders.class.title'),
        body: t('tools.reminders.class.body') });
      if (!mounted.current) return;
      if (result?.status === 'permission-denied') setPermission('denied');
      setReminderStatus(!result || result.status === 'stale' ? 'stale' : result.deferred > 0 ? 'partial' : null);
    } catch {
      if (mounted.current) setReminderStatus('failed');
    }
  }, [t]);
  const refreshRef = React.useRef(refreshReminders);
  refreshRef.current = refreshReminders;
  const retryPermission = React.useCallback(async () => {
    try {
      const status = await requestFirstTimetablePermission();
      if (!mounted.current) return;
      setPermission(status);
      if (status === 'granted') await refreshRef.current();
    } catch {
      if (mounted.current) setPermission('unavailable');
    }
  }, []);
  React.useEffect(() => {
    let active = true;
    mounted.current = true;
    const update = async (firstEntry: boolean) => {
      try {
        // 进课表页不再立刻弹系统授权（没有上下文）：只读状态，由页内「开启上课提醒」按钮在用户主动时才请求
        const status = await notificationPermission.read();
        if (!active) return;
        setPermission(status);
        if (status === 'granted') await refreshRef.current();
      } catch {
        if (active) setPermission('unavailable');
      }
    };
    void update(true);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void update(false);
    });
    return () => { active = false; mounted.current = false; listener.remove(); };
  }, []);
  const [week, setWeek] = React.useState(() =>
    clampWeek(initialWeek ?? currentTeachingWeek() ?? 1)
  );
  /**
   * 阶段C-03：深链/通知带进来的周次只在**首次或参数变化**时应用，
   * ⛔ 不覆盖用户手动翻周（用户翻过之后参数没变就不再拉回）。
   */
  const appliedFocusWeek = React.useRef<number | null>(initialWeek);
  React.useEffect(() => {
    if (initialWeek === null || initialWeek === appliedFocusWeek.current) return;
    appliedFocusWeek.current = initialWeek;
    setSelected(null);
    setWeek(clampWeek(initialWeek));
  }, [initialWeek]);
  const [selected, setSelected] = React.useState<TimetableMeeting | null>(null);
  const selectWeek = React.useCallback((next: number) => {
    setSelected(null); // 换周后旧课程详情不再成立
    setWeek(next);
  }, []);
  const loadWeek = async (target: number) => {
    const owner = timetableIdentity().epoch;
    try { return await getScheduleWeek(target); }
    catch (error) {
      if (owner !== timetableIdentity().epoch) throw error;
      throw toToolsError(error, await session.handleAuthFailure(error));
    }
  };
  const timetable = useTimetableWeek(week, loadWeek);
  const previousWeek = useTimetableWeek(week > 1 ? week - 1 : week, loadWeek);
  const shown = timetable.week ? { ...weekdayTimetableWeek(timetable.week),
    previousSunday: week > 1 && previousWeek.week?.week === week - 1 ? previousWeek.week.days[7] : [] } : null;
  // 本周课程 → 课程色（同课同色、异课异色）；`null` 时兜底调色板第一色
  const accents = React.useMemo(() => (shown === null ? null : courseAccentMap(shown)), [shown]);
  const resolveAccent = React.useCallback(
    (meeting: TimetableMeeting): CourseAccent =>
      accents?.get(courseKey(meeting)) ?? FALLBACK_COURSE_ACCENT,
    [accents]
  );
  const totalWeeks = shown?.totalWeeks ?? FALLBACK_TOTAL_WEEKS;
  const highlight = shouldHighlightToday(week, shown?.currentWeek ?? null) ? todayWeekday() : null;
  // 阶段C-03：有定位课程时优先标出它所在的那天（仅当正在显示它所在的那一周）
  const focusWeekday = shown === null ? null : focusCourseWeekday(shown, focusCourseCode);
  // 圆点表示「今天」：本周永远标今天，只有看别的周时才用它指出那节课在哪天
  const resolvedHighlight = highlight ?? focusWeekday;
  // 当前时间线每分钟走一次
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const nowMinutes = highlight === null ? null : schoolClockMinutes(new Date());
  const [mode, setMode] = React.useState<'week' | 'day'>('week');
  const [day, setDay] = React.useState(() => todayWeekday() ?? 1);
  const currentWeek = shown?.currentWeek ?? currentTeachingWeek() ?? null;
  const range = weekDateRange(resolveSemesterContext().semester, week) as { start: string; end: string } | null;
  const dayNumbers = React.useMemo(() => {
    const map: Record<number, number> = {};
    for (let item = 1; range && item <= 7; item += 1) map[item] = Number(String(addDaysYmd(range.start, item - 1)).slice(8));
    return map;
  }, [range?.start]);
  const isEmpty = shown !== null && Object.values(shown.days).every((meetings) => (meetings ?? []).length === 0);
  // 选中课程在本周的全部时段（同一 courseCode，跨天/跨时段）
  const occurrences = React.useMemo(() => {
    if (selected === null || shown === null) return [];
    const key = courseKey(selected);
    const list: TimetableMeeting[] = [];
    for (const day of Object.keys(shown.days)) {
      for (const meeting of shown.days[Number(day)] ?? []) {
        if (courseKey(meeting) === key) list.push(meeting);
      }
    }
    if (shown.previousSunday?.includes(selected)) list.push(selected);
    return list;
  }, [selected, shown]);
  // 每次点提醒只自动打开一次；用户关掉之后不再弹
  const openedFocus = React.useRef<string | null>(null);
  const focused = week === initialWeek ? focusMeeting(shown, focusCourseCode, focusAt) : null;
  React.useEffect(() => {
    const key = `${initialWeek}:${focusCourseCode}:${focusAt}`;
    if (focused === null || openedFocus.current === key) return;
    openedFocus.current = key;
    setSelected(focused);
  }, [focused, initialWeek, focusCourseCode, focusAt]);
  const closeSheet = React.useCallback(() => setSelected(null), []);
  return <Screen titleKey="tools.timetable" bottomMode="own" testID="screen-phase3-timetable" {...badge}
    topBarActions={<IconButton testID="timetable-refresh" Icon={RefreshCw} accessibilityLabel={t('action.refresh')} onPress={timetable.reload} />}>
    <View style={{ flex: 1, padding: theme.space('space_4'), gap: theme.space('space_3') }}>
      {permission === 'granted' && reminderStatus ? <View style={{ gap: theme.space('space_1') }}>
        <Text role="body">{t(reminderStatus === 'failed' ? 'tools.moodle.reminders.failed'
          : reminderStatus === 'partial' ? 'tools.moodle.reminders.partial' : 'tools.moodle.reminders.stale')}</Text>
        <Button testID="timetable-reminder-retry" variant="secondary" label={t('action.refresh')}
          onPress={() => { void refreshReminders(); }} />
      </View> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        <WeekSwitcher value={week} totalWeeks={totalWeeks} current={currentWeek} onChange={selectWeek}
          range={range ? `${formatWhen(range.start, locale, { dateOnly: true })} – ${formatWhen(range.end, locale, { dateOnly: true })}` : ''} />
        <SegmentedControl testID="timetable-mode" value={mode} onChange={(next) => setMode(next === 'day' ? 'day' : 'week')}
          style={{ width: theme.space('space_12') * 2 + theme.space('space_6') }}
          options={[{ value: 'week', label: t('timetable.mode.week') }, { value: 'day', label: t('timetable.mode.day') }]} />
      </View>
      {timetable.source === 'cache' ? <OfflineBanner testID="timetable-stale" variant="stale" message={t('timetable.stale')} actionLabel={t('action.refresh')} onAction={timetable.reload} /> : null}
      {timetable.loading && !shown ? <LoadingState testID="timetable-loading" /> : timetable.error && !shown ?
        <ErrorState testID="timetable-error" error={timetable.error} onAction={timetable.reload} /> : shown === null ? null :
        mode === 'day'
          ? <DayAgenda week={shown} day={day} dayNumbers={dayNumbers} today={highlight} nowMinutes={nowMinutes}
              getCourseAccent={resolveAccent} onSelectDay={setDay} onPressMeeting={setSelected} />
          : <View style={{ flex: 1 }}>{renderGrid({ week: shown, visibleWeekdays: visibleTimetableWeekdays(shown),
              getCourseAccent: resolveAccent, highlightWeekday: resolvedHighlight, testID: 'timetable-grid',
              onPressMeeting: setSelected, nowMinutes, nowWeekday: highlight, dayNumbers,
            })}</View>}
      {/* 提醒卡放在网格下面（原型 Timetable）；游客看到「去登录」时不画 */}
      {permission !== null && permission !== 'granted' && !(timetable.error?.kind === 'signin' && !shown) ?
        <Surface rounded="radius_large" padding="space_3" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space('space_2') }}>
          <View style={{ flex: 1, minWidth: theme.space('space_12') * 3 }}>
            <Text testID="timetable-reminder-explanation" role="body" colorToken="text-secondary">
              {t(permission === 'unavailable' ? 'me.settings.notifications.unavailable' : 'tools.reminders.class.ask')}
            </Text>
          </View>
          {permission === 'undetermined' ? <Button testID="timetable-reminder-request" size="small"
            label={t('timetable.reminder.enable')} onPress={() => { void retryPermission(); }} /> : null}
          {permission === 'denied' ? <Button testID="timetable-reminder-settings" variant="secondary" size="small"
            label={t('me.settings.notifications.openSettings')}
            onPress={() => { void notificationPermission.openSettings(); }} /> : null}
        </Surface> : null}
      {/* 本周没课时引导去教务 AC（导入的唯一入口） */}
      {isEmpty ? <Button testID="timetable-import" label={t('timetable.importFromAc')} variant="primary"
        onPress={() => router.push({ pathname: '/system/[id]', params: { id: 'ac' } })} /> : null}
    </View>
    {selected !== null ? (
      <TimetableSheetHost
        meeting={selected}
        occurrences={occurrences}
        accent={resolveAccent(selected)}
        onClose={closeSheet}
      />
    ) : null}
  </Screen>;
}

/**
 * 弹窗宿主：`O06 BottomSheet` 需要底部 inset，而 inset 只能由 `Screen` 上下文提供
 * （宪法 17.1-S2/S7）。所以把这一小段放在 `Screen` 子树里，只做"取 inset → 传给容器"。
 */
function TimetableSheetHost(props: {
  meeting: TimetableMeeting;
  occurrences: readonly TimetableMeeting[];
  accent: CourseAccent;
  onClose: () => void;
}): React.ReactElement {
  const screen = useScreenInsets();
  return (
    <CourseInfoSheet
      meeting={props.meeting}
      occurrences={props.occurrences}
      accent={props.accent}
      onClose={props.onClose}
      bottomInset={screen.insets.bottom}
    />
  );
}
