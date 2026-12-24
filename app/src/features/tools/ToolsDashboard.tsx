import * as React from 'react';
import { formatWhen } from '@/shared/time';
import { AppState, View } from 'react-native';
import { useRouter } from 'expo-router';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { currentTeachingWeek, clampWeek, kualaLumpurCalendarParts, resolveSemesterContext, addDaysYmd } from '../../../../shared/config/semesters';
import { getScheduleWeek } from '../../../../shared/api/schedule';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingState } from '@/components/ui/LoadingState';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import { Screen } from '@/components/ui/Screen';
import { BookIcon, PinIcon, StudentIcon, WrenchIcon } from '@/components/ui/BrandIcons';
import { Icon } from '@/components/ui/Icon';
import { Pressable } from '@/components/ui/Pressable';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { useMailboxBadge } from '@/features/mailbox/useUnread';
import { timetableIdentity } from './cacheIdentity';
import { meetingsOf, formatClockTime } from '@/features/me/dashboard';
import { useTodayTodos } from '@/features/todos/useTodayTodos';
import { toggleTodo } from '@/features/todos/todoApi';
import { notifyTodosChanged } from '@/features/todos/todos';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { SCHOOL_SYSTEMS } from './schoolSystems';
import * as WebBrowser from 'expo-web-browser';

const ASKA_URL = 'https://app.xmu.edu.my/Maintenance';
import { requestWeek, todayWeekday, useTimetableWeek, type TimetableMeeting } from './timetable';
import { clockMinutes } from './timetableView';
import { toToolsError } from './requestError';
import { nextHoliday, remainingTodayCourses, schoolClockMinutes, selectCoursesNow } from './todaySummary';
import { HolidaysContent } from './HolidaysScreen';

const SYSTEM_ICONS = { ac: StudentIcon, moodle: BookIcon, checkin: PinIcon } as const;
export function ToolsDashboardContent({ onRequestError }: { onRequestError?: (error: unknown) => Promise<AppError> }): React.ReactElement {
  const session = useSession();
  const handleError = onRequestError ?? session.handleAuthFailure;
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [holidaysOpen, setHolidaysOpen] = React.useState(false);
  const closeHolidays = React.useCallback(() => setHolidaysOpen(false), []);
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') setNow(new Date()); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  const day = kualaLumpurCalendarParts(now).ymd;
  const week = clampWeek(currentTeachingWeek(now) ?? 1);
  const loadWeek = async (target: number) => {
    const owner = timetableIdentity().epoch;
    try { return await getScheduleWeek(target); }
    catch (error) {
      if (owner !== timetableIdentity().epoch) throw error;
      throw toToolsError(error, await handleError(error));
    }
  };
  const timetable = useTimetableWeek(week, loadWeek);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const currentContext = resolveSemesterContext(now);
  const previousContext = resolveSemesterContext(yesterday);
  const sameSemester = currentContext.status === 'during' && previousContext.status === 'during'
    && currentContext.startDate === previousContext.startDate;
  const previousTimetable = useTimetableWeek(sameSemester ? clampWeek(previousContext.week ?? week) : week, loadWeek);
  const todos = useTodayTodos(handleError, day);
  const minutes = schoolClockMinutes(now);
  const todayCourses = remainingTodayCourses(meetingsOf(timetable.week, timetable.week?.currentWeek == null ? null : todayWeekday(now)), minutes);
  const previousCourses = sameSemester ? meetingsOf(previousTimetable.week, todayWeekday(yesterday)) : [];
  const { current, next } = selectCoursesNow(todayCourses, minutes, previousCourses);
  const courses = current && !todayCourses.includes(current) ? [current, ...todayCourses] : todayCourses;
  const [future, setFuture] = React.useState<{ course: TimetableMeeting; date: string } | null>(null);
  const [futureError, setFutureError] = React.useState(false);
  const [futureRetry, setFutureRetry] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setFuture(null); setFutureError(false);
    const weekday = todayWeekday(now);
    if (!timetable.week || timetable.week.currentWeek === null || next || weekday === null
      || currentContext.status !== 'during') return () => { active = false; };
    const epoch = timetableIdentity().epoch;
    const seek = async () => {
      try {
        for (let target = week; target <= currentContext.totalWeeks; target += 1) {
          const data = target === week ? timetable.week : await requestWeek(target, loadWeek);
          if (!active || timetableIdentity().epoch !== epoch || !data) return;
          const firstDay = target === week ? weekday + 1 : 1;
          for (let targetDay = firstDay; targetDay <= 7; targetDay += 1) {
            const first = [...(data.days[targetDay] ?? [])]
              .filter((item) => clockMinutes(item.startTime) !== null)
              .sort((a, b) => clockMinutes(a.startTime)! - clockMinutes(b.startTime)!)[0];
            if (first) {
              const date = addDaysYmd(day, (target - week) * 7 + targetDay - weekday);
              if (date && active) setFuture({ course: first, date });
              return;
            }
          }
        }
      } catch {
        if (active && timetableIdentity().epoch === epoch) setFutureError(true);
      }
    };
    void seek();
    return () => { active = false; };
  }, [day, week, timetable.week, next, currentContext.status, currentContext.totalWeeks, futureRetry]);
  const holiday = nextHoliday(day);
  if (holidaysOpen) return <HolidaysContent now={now} onBack={closeHolidays} />;
  const cardHead = (title: string, action?: React.ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_4') }}>
      <Text role="headline" emphasis="strong" colorToken="text-primary">{title}</Text>
      {action}
    </View>
  );
  return <View testID="tools-dashboard-content" style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    <Surface testID="tools-courses" rounded="radius_large" style={{ gap: theme.space('space_2'), paddingVertical: theme.space('space_3') }}>
      {cardHead(t('tools.dashboard.schedule'),
        <Button testID="tools-timetable" label={t('tools.dashboard.fullTimetable')} variant="link" size="small" onPress={() => router.push('/tools/timetable')} />)}
      {current ? <Text role="caption" testID="tools-current-course">{t('tools.dashboard.current', { name: current.courseName ?? current.courseCode })}</Text> : null}
      {next ? <Text role="caption" testID="tools-next-course">{t('tools.dashboard.next', { name: next.courseName ?? next.courseCode })}</Text> : null}
      {!next && future ? <Text role="caption" testID="tools-next-course">{t('tools.dashboard.next', {
        name: `${future.course.courseName ?? future.course.courseCode} (${formatWhen(future.date, locale, { dateOnly: true })} ${formatClockTime(future.course.startTime)})`,
      })}</Text> : null}
      {futureError ? <ErrorState testID="tools-next-error" error={{ kind: 'unknown' }} onAction={() => setFutureRetry((value) => value + 1)} /> : null}
      {timetable.source === 'cache' ? <OfflineBanner testID="tools-courses-stale" variant="stale" message={t('timetable.stale')} actionLabel={t('action.refresh')} onAction={timetable.reload} /> : null}
      {timetable.loading && !timetable.week ? <LoadingState testID="tools-courses-loading" /> : timetable.error?.kind === 'signin' && !timetable.week ? <ListItem testID="tools-courses-signin" title={t('error.signin.perceive')} subtitle={t('error.signin.understand')} onPress={() => router.push('/login')} /> : timetable.error && !timetable.week ? <ErrorState testID="tools-courses-error" error={timetable.error} onAction={timetable.reload} /> : courses.length === 0 ? <Text role="body" colorToken="text-secondary" style={{ paddingHorizontal: theme.space('space_4') }}>{t('tools.dashboard.noCourses')}</Text> :
        courses.slice(0, 3).map((course, index) => <ListItem key={`${course.courseCode}:${index}`} title={course.courseName ?? course.courseCode} subtitle={t('tools.dashboard.courseLine', { start: formatClockTime(course.startTime), end: formatClockTime(course.endTime), venue: course.venue ?? t('tools.dashboard.noVenue') })} onPress={() => router.push('/tools/timetable')} />)}
    </Surface>
    <Pressable
      testID="tools-holidays"
      accessibilityLabel={holiday ? t('tools.dashboard.holidayLine', { name: { zh: holiday.nameZh, en: holiday.nameEn }[locale], start: formatWhen(holiday.start, locale, { dateOnly: true }), end: formatWhen(holiday.end, locale, { dateOnly: true }) }) : t('tools.dashboard.noHoliday')}
      contentAlign="stretch"
      onPress={() => setHolidaysOpen(true)}
    >
      <Surface rounded="radius_large" padding="space_4">
        <View testID="tools-holiday-open" style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
          {holiday ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_1'), paddingHorizontal: theme.space('space_3'), paddingVertical: theme.space('space_2'), borderRadius: theme.radius('radius_medium'), backgroundColor: theme.color['action-accent'].value }}>
            {/* 假期当天写「今天」，⛔ 不写「0 天」 */}
            {holiday.start <= day ? <Text role="label" emphasis="strong" colorToken="text-on-accent">{t('tools.dashboard.holidayToday')}</Text> : <>
              <Text role="headline" emphasis="strong" colorToken="text-on-accent">{String(Math.max(0, Math.round((Date.parse(`${holiday.start}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000)))}</Text>
              <Text role="label" emphasis="strong" colorToken="text-on-accent">{t('tools.dashboard.holidayDays', { n: Math.max(0, Math.round((Date.parse(`${holiday.start}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000)) })}</Text>
            </>}
          </View> : null}
          <View style={{ flex: 1 }}>
            <Text role="body" emphasis="strong" colorToken="text-primary" numberOfLines={2}>{holiday ? { zh: holiday.nameZh, en: holiday.nameEn }[locale] : t('tools.dashboard.noHoliday')}</Text>
            {holiday ? <Text role="caption" colorToken="text-secondary">{holiday.start === holiday.end ? formatWhen(holiday.start, locale, { dateOnly: true }) : `${formatWhen(holiday.start, locale, { dateOnly: true })} – ${formatWhen(holiday.end, locale, { dateOnly: true })}`}</Text> : null}
          </View>
          <Icon source={ChevronRight} size="body" tint="secondary" />
        </View>
      </Surface>
    </Pressable>
    <Surface testID="tools-school" rounded="radius_large" style={{ gap: theme.space('space_2'), paddingVertical: theme.space('space_3') }}>
      {cardHead(t('tools.systems.title'))}
      {/* ASKA 是学校的报修平台：应用内浏览器打开，账号密码只在学校页面里输入 */}
      {/* 四个一排、名字最多两行（⛔ 不截成 "AC Syst…"） */}
      <View testID="tools-school-actions" style={{ flexDirection: 'row', paddingHorizontal: theme.space('space_2') }}>
        {[
          ...SCHOOL_SYSTEMS.map((system) => ({ key: system.id as string, label: t(system.titleKey), icon: SYSTEM_ICONS[system.id], onPress: () => router.push({ pathname: '/system/[id]', params: { id: system.id } }) })),
          { key: 'aska', label: t('tools.aska'), icon: WrenchIcon, onPress: () => { void WebBrowser.openBrowserAsync(ASKA_URL); } },
        ].map((action) => (
          <Pressable key={action.key} testID={`tools-school-actions-${action.key}`} accessibilityLabel={action.label} onPress={action.onPress}
            contentAlign="stretch" style={{ flex: 1, alignItems: 'center', gap: theme.space('space_1'), paddingVertical: theme.space('space_2') }}>
            <Icon source={action.icon} size="large" tint="brand" />
            <Text role="caption" colorToken="text-primary" numberOfLines={2} maxFontSizeMultiplier={1.2} style={{ textAlign: 'center' }}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
    </Surface>
    <Surface testID="tools-today-todos" rounded="radius_large" style={{ gap: theme.space('space_2'), paddingVertical: theme.space('space_3') }}>
      {cardHead(t('tools.dashboard.todos'), <View style={{ flexDirection: 'row' }}>
        <Button testID="tools-todos" label={t('tools.dashboard.allTodos')} variant="link" size="small" onPress={() => router.push('/tools/todos')} />
        <Button testID="tools-calendar" label={t('calendar.title')} variant="link" size="small" onPress={() => router.push('/tools/calendar' as never)} />
      </View>)}
      {todos.loading ? <LoadingState testID="tools-todos-loading" /> : todos.error?.kind === 'signin' ? <ListItem testID="tools-todos-signin" title={t('error.signin.perceive')} subtitle={t('error.signin.understand')} onPress={() => router.push('/login')} /> : todos.error ? <ErrorState testID="tools-todos-error" error={todos.error} onAction={todos.reload} /> : todos.data ? <>
        <Text role="caption" style={{ paddingHorizontal: theme.space('space_4') }}>{t('tools.dashboard.todoCount', { total: todos.data.total, completed: todos.data.completed })}</Text>
        {todos.data.top.length ? todos.data.top.map((todo) => <ListItem key={todo.id} testID={`tools-todo-${todo.id}`} title={todo.title} variant="select" selected={false}
          onToggleSelect={() => { void toggleTodo(todo.id).then(() => notifyTodosChanged()).catch((error) => { void handleError(error); }); }} />) : <Text role="body" colorToken="text-secondary" style={{ paddingHorizontal: theme.space('space_4') }}>{t('tools.dashboard.noTodos')}</Text>}
      </> : null}
      {/* 原型 Tools：卡底一条虚线「新建」 */}
      <Pressable testID="tools-todo-new" accessibilityLabel={t('tools.todos.create')} onPress={() => router.push('/tools/todos/new')}
        style={{ marginHorizontal: theme.space('space_4'), minHeight: theme.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius('radius_medium'), borderStyle: 'dashed', borderWidth: theme.borderWidth('border_width_hairline'), borderColor: theme.color['border-strong'].value }}>
        <Text role="label" colorToken="text-secondary">{`＋ ${t('tools.todos.create')}`}</Text>
      </Pressable>
    </Surface>
  </View>;
}

export function ToolsDashboardScreen(): React.ReactElement {
  const session = useSession();
  const badge = useMailboxBadge();
  return <Screen testID="screen-tools-dashboard" titleKey="screen.tools" bottomMode="own" scroll {...badge}>
    <ToolsDashboardContent onRequestError={session.handleAuthFailure} />
  </Screen>;
}
