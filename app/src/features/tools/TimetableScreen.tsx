import * as React from 'react';
import { AppState, ScrollView, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { clampWeek, currentTeachingWeek, FALLBACK_TOTAL_WEEKS } from '../../../../shared/config/semesters';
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
import { focusCourseWeekday } from './timetableFocus';;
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

/** 让某一周居中需要滚到哪（纯函数）；量不到视口或内容宽时退回该项左缘。 */
export function weekScrollOffset(item: { x: number; width: number }, viewport: number, content: number): number {
  if (viewport <= 0 || content <= 0) return item.x;
  return Math.max(0, Math.min(item.x + item.width / 2 - viewport / 2, content - viewport));
}

function WeekNumbers({ value, totalWeeks, onChange, legacyControls }: { value: number; totalWeeks: number; onChange: (value: number) => void; legacyControls: boolean }) {
  const theme = useTheme();
  const { t } = useI18n();
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const items = React.useRef<Record<number, { x: number; width: number }>>({});
  const viewport = React.useRef(0);
  const content = React.useRef(0);
  // 选中周居中，两端不越界（issue 181：原先顶到最左，末几周只剩两个数字和一片空白）
  const reveal = React.useCallback((week: number) => {
    const item = items.current[week];
    if (!item) return;
    scroll.current?.scrollTo({ x: weekScrollOffset(item, viewport.current, content.current), animated: !theme.reduceMotion });
  }, [theme.reduceMotion]);
  React.useEffect(() => { reveal(value); }, [value, reveal]);
  return <View testID={legacyControls ? 'timetable-weeks' : undefined}><ScrollView testID="timetable-week-numbers" ref={scroll} horizontal showsHorizontalScrollIndicator={false}
    onLayout={(event) => { viewport.current = event.nativeEvent.layout.width; reveal(value); }}
    onContentSizeChange={(width) => { content.current = width; reveal(value); }}
    contentContainerStyle={{ gap: theme.space('space_2'), paddingVertical: theme.space('space_1') }}>
      {Array.from({ length: totalWeeks }, (_, index) => index + 1).map((week) => {
        const selected = week === value;
        return <View key={week}
          onLayout={(event) => {
            const { x, width } = event.nativeEvent.layout;
            items.current[week] = { x, width };
            if (selected) reveal(week);
          }}>
          <Pressable testID={`week-number-${week}`} accessibilityLabel={t('timetable.weekLabel', { n: week })}
            selected={selected} onPress={() => onChange(week)}>
            {/* 周次胶囊：选中 = 品牌填充 + 反白字，未选中 = 下沉底 + 次要字（两对都过对比度门） */}
            <View style={{
              minWidth: theme.space('space_8'),
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: theme.space('space_1'),
              paddingHorizontal: theme.space('space_2'),
              borderRadius: theme.radius('radius_full'),
              backgroundColor: theme.color[selected ? 'action-primary' : 'bg-sunken'].value,
            }}>
              <Text role="label" emphasis={selected ? 'strong' : 'regular'}
                colorToken={selected ? 'text-on-fill' : 'text-secondary'}>{String(week)}</Text>
            </View>
          </Pressable>
        </View>;
      })}
    </ScrollView></View>;
}

/** The navigation/UI owner supplies the existing P11 renderer with its extended inputs. */
export function TimetableScreen({ renderGrid, legacyControls = false, initialWeek = null, focusCourseCode = null }: {
  renderGrid: (props: TimetableRenderProps) => React.ReactNode;
  legacyControls?: boolean;
  /** 阶段C-03：通知/深链带进来的周次（非法由路由层过滤） */
  initialWeek?: number | null;
  /** 阶段C-03：要标出的课程码（只用于高亮那天，不选课、不弹详情） */
  focusCourseCode?: string | null;
}): React.ReactElement {
  useSession();
  return <OwnedTimetableScreen key={timetableIdentity().epoch} renderGrid={renderGrid} legacyControls={legacyControls}
    initialWeek={initialWeek} focusCourseCode={focusCourseCode} />;
}

function OwnedTimetableScreen({ renderGrid, legacyControls, initialWeek, focusCourseCode }: {
  renderGrid: (props: TimetableRenderProps) => React.ReactNode;
  legacyControls: boolean;
  initialWeek: number | null;
  focusCourseCode: string | null;
}): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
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
  const resolvedHighlight = focusWeekday ?? highlight;
  // 当前时间线每分钟走一次
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const nowMinutes = highlight === null ? null : schoolClockMinutes(new Date());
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
  const closeSheet = React.useCallback(() => setSelected(null), []);
  return <Screen titleKey="tools.timetable" bottomMode="own" testID="screen-phase3-timetable" {...badge}>
    <View style={{ flex: 1, padding: theme.space('space_4'), gap: theme.space('space_3') }}>
      {permission === 'granted' && reminderStatus ? <View style={{ gap: theme.space('space_1') }}>
        <Text role="body">{t(reminderStatus === 'failed' ? 'tools.moodle.reminders.failed'
          : reminderStatus === 'partial' ? 'tools.moodle.reminders.partial' : 'tools.moodle.reminders.stale')}</Text>
        <Button testID="timetable-reminder-retry" variant="secondary" label={t('action.refresh')}
          onPress={() => { void refreshReminders(); }} />
      </View> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        {legacyControls ? <IconButton testID="timetable-prev" Icon={ChevronLeft} accessibilityLabel={t('timetable.prevWeek')}
          onPress={() => selectWeek(clampWeek(week - 1, totalWeeks))} /> : null}
        <View style={{ flex: 1 }}><WeekNumbers value={week} totalWeeks={totalWeeks} onChange={selectWeek} legacyControls={legacyControls} /></View>
        {legacyControls ? <IconButton testID="timetable-next" Icon={ChevronRight} accessibilityLabel={t('timetable.nextWeek')}
          onPress={() => selectWeek(clampWeek(week + 1, totalWeeks))} /> : null}
      </View>
      {timetable.source === 'cache' ? <OfflineBanner testID="timetable-stale" variant="stale" message={t('timetable.stale')} actionLabel={t('action.refresh')} onAction={timetable.reload} /> : null}
      {timetable.loading && !shown ? <LoadingState testID="timetable-loading" /> : timetable.error && !shown ?
        <ErrorState testID="timetable-error" error={timetable.error} onAction={timetable.reload} /> : shown === null ? null :
        // 2026-10-18：即使这周没课也**画完整时间轴**（08:00–21:00 空着），不再用空态替换网格
          <View style={{ flex: 1 }}>{renderGrid({ week: shown, visibleWeekdays: visibleTimetableWeekdays(shown),
            getCourseAccent: resolveAccent, highlightWeekday: resolvedHighlight, testID: 'timetable-grid',
            onPressMeeting: setSelected, nowMinutes,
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
      {/* 底部：本周没课时引导去教务 AC（导入的唯一入口）；刷新常驻 */}
      <View style={{ flexDirection: 'row', gap: theme.space('space_2') }}>
        {shown !== null && Object.values(shown.days).every((meetings) => (meetings ?? []).length === 0) ? (
          <View style={{ flex: 1 }}>
            <Button testID="timetable-import" label={t('timetable.importFromAc')} variant="primary"
              onPress={() => router.push({ pathname: '/system/[id]', params: { id: 'ac' } })} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Button testID="timetable-refresh" label={t('action.refresh')} variant="ghost"
            onPress={timetable.reload} />
        </View>
      </View>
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
