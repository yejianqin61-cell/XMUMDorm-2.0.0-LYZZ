/**
 * 广场「今日」tab 的内容（2026-10-18 所有者指令）
 *
 * 两块，顺序固定：
 *   ① 今日课表 —— 今天**全部**课程（教学周外显示"今天没有课"）；
 *   ② Moodle 待交 —— 最近 3 条未过期 DDL；未同步时给同步入口。
 *
 * 边界：
 *   · 只读缓存 + 复用课表 hook，⛔ 不在这里发 Moodle 请求；
 *   · 纵向滚动归本 pane，横向手势归广场分页（`nestedScrollEnabled`）；
 *   · 每 60s 重算一次"今天/明天/分钟"，让跨零点与临近 DDL 不会停在旧文案。
 */

import { useTabBarScroll } from '@/features/navigation/tabBarState';
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { ErrorState } from '@/components/ui/ErrorState';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingState } from '@/components/ui/LoadingState';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Surface } from '@/components/ui/Surface';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { clockMinutes } from '@/features/tools/timetableView';
import { schoolClockMinutes } from '@/features/tools/todaySummary';
import { Text } from '@/components/ui/Text';
import { AccentScope, useTheme } from '@/design-system/theme';
import { useI18n, type Translate } from '@/i18n';
import { formatClockTime } from '@/features/me/dashboard';
import type { TimetableMeeting } from '@/features/tools/timetable';
import { PaneScrollView, useSquarePaneScroll } from './SquarePaneScroll';
import { SquareModuleEntries } from './SquareModuleEntries';
import { NewsCard } from '@/features/campus-news/NewsCard';
import { HotTopicsCard } from '@/features/topics/HotTopicsCard';
import { HotPostCard } from './HotPostCard';
import { agendaCourses, deadlineWhen } from './todayAgenda';
import { useMoodleAgenda } from './useMoodleAgenda';
import { useTodayTimetable } from './useTodayTimetable';
import { useTodayTodos } from '@/features/todos/useTodayTodos';
import { toggleTodo } from '@/features/todos/todoApi';
import { notifyTodosChanged } from '@/features/todos/todos';

/** 截止时间的单行文案（课程名 · 今天/明天/日期 + 时钟） */
export function deadlineLine(
  t: Translate,
  deadline: { courseName: string; title: string; dueAt: number },
  now: number
): { title: string; subtitle: string } {
  const when = deadlineWhen(now, deadline.dueAt);
  const date = when === null ? '' : when.ymd.slice(5);
  const clock = when?.clock ?? '';
  const due = when === null
    ? t('square.today.deadlineLater', { date, clock })
    : when.kind === 'today'
      ? t('square.today.deadlineToday', { clock })
      : when.kind === 'tomorrow'
        ? t('square.today.deadlineTomorrow', { clock })
        : t('square.today.deadlineLater', { date, clock });
  return {
    title: deadline.title,
    subtitle: deadline.courseName === '' ? due : `${deadline.courseName} · ${due}`,
  };
}

/** 签到入口的时间窗：开课时刻前后各这么多分钟 */
const CHECKIN_WINDOW_MIN = 15;

export function TodayPane(): React.ReactElement {
  const theme = useTheme();
  const tabBar = useTabBarScroll();
  const paneScroll = useSquarePaneScroll();
  const { t } = useI18n();
  const router = useRouter();
  const [now, setNow] = React.useState(() => new Date());

  React.useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const timetable = useTodayTimetable(now);
  const agenda = useMoodleAgenda(now.getTime());
  const courses = React.useMemo<TimetableMeeting[]>(
    () => (timetable.week === null ? [] : agendaCourses(timetable.week, now)),
    [timetable.week, now]
  );

  const loadingCourses = timetable.loading && timetable.week === null;
  // 今日待办并入时间轴末尾（游客读本机待办）；取不到就不画，⛔ 不给首页多一个错误态
  const todos = useTodayTodos();

  // 原型 Main 的时间轴：**今天截止**的作业按时间插进课程之间；其余仍列在下方「Moodle 待交」
  const indexed = (agenda.synced ? agenda.deadlines : []).map((deadline, index) => ({ deadline, index }));
  const dueToday = indexed.filter((d) => deadlineWhen(now.getTime(), d.deadline.dueAt)?.kind === 'today');
  const dueLater = indexed.filter((d) => !dueToday.includes(d));
  const timeline = [
    ...courses.map((course, index) => ({ kind: 'course' as const, at: clockMinutes(course.startTime) ?? 0, course, index })),
    ...dueToday.map(({ deadline, index }) => ({ kind: 'deadline' as const, at: clockMinutes(deadlineWhen(now.getTime(), deadline.dueAt)?.clock) ?? 0, deadline, index })),
  ].sort((a, b) => a.at - b.at);

  // 「多久后」只标下一节课（原型 Main）
  const nowMinutes = schoolClockMinutes(now);
  const nextIndex = courses.findIndex((course) => (clockMinutes(course.startTime) ?? -1) > nowMinutes);
  const startsIn = (minutes: number): string => minutes < 60
    ? t('square.today.startsInMinutes', { n: minutes })
    : t('square.today.startsInHours', { n: Math.round(minutes / 60) });
  const needsSignin = timetable.error?.kind === 'signin' && timetable.week === null;

  const deadlineRow = ({ deadline, index }: (typeof indexed)[number]) => {
    const line = deadlineLine(t, deadline, now.getTime());
    return (
      <ListItem
        key={deadline.key}
        testID={`today-deadline-${index}`}
        title={line.title}
        subtitle={line.subtitle}
        leading={<Text role="label" emphasis="strong" colorToken="text-primary">{deadlineWhen(now.getTime(), deadline.dueAt)?.clock ?? ''}</Text>}
        onPress={() => router.push('/system/moodle')}
      />
    );
  };

  return (
    <PaneScrollView
      testID="today-pane"
      onScroll={(event) => tabBar.onScrollOffset(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
      nestedScrollEnabled
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        padding: theme.space('space_4'),
        paddingBottom: theme.space('space_8') + tabBar.clearance,
        paddingTop: theme.space('space_4') + (paneScroll?.topInset ?? 0),
        gap: theme.space('space_6'),
      }}
    >
      {/* 黄底高亮：今天最重要的一块（所有者 2026-12-25） */}
      <Surface testID="today-timeline" rounded="radius_large" style={{ backgroundColor: theme.color['action-accent'].value, gap: theme.space('space_3'), paddingVertical: theme.space('space_3') }}>
      <AccentScope>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_4') }}>
        <Text role="headline" emphasis="strong" colorToken="text-primary">{t('square.today.title')}</Text>
        <Button testID="today-full-timetable" label={t('square.today.fullTimetable')} variant="link" size="small" onPress={() => router.push('/tools/timetable')} />
      </View>
      <View testID="today-courses" style={{ gap: theme.space('space_2') }}>
        {/* 游客：一行入口，下面仍排本机已有的截止（issue 171） */}
        {!loadingCourses && needsSignin ? (
          <ListItem
            testID="today-courses-signin"
            title={t('error.signin.perceive')}
            subtitle={t('error.signin.understand')}
            onPress={() => router.push('/login')}
          />
        ) : null}
        {loadingCourses ? (
          <LoadingState testID="today-courses-loading" />
        ) : timetable.error !== null && !needsSignin && timetable.week === null ? (
          <ErrorState
            testID="today-courses-error"
            error={timetable.error}
            onAction={timetable.reload}
          />
        ) : timeline.length === 0 ? (
          needsSignin ? null : (
            <Text role="body" colorToken="text-secondary" style={{ paddingHorizontal: theme.space('space_4') }}>
              {t('square.today.noCourses')}
            </Text>
          )
        ) : (
          timeline.map((entry) => {
            if (entry.kind === 'deadline') return deadlineRow(entry);
            const { course, index } = entry;
            const start = clockMinutes(course.startTime);
            const end = clockMinutes(course.endTime);
            const nowMin = schoolClockMinutes(now);
            const ongoing = start !== null && end !== null && start <= nowMin && nowMin < end;
            return (
            <View
              key={`${course.courseCode}:${course.startTime ?? ''}:${index}`}
              style={ongoing ? {
                borderRadius: theme.radius('radius_medium'),
                borderWidth: theme.borderWidth('border_width_brutal'),
                // 卡底是黄色：进行中的课用品牌蓝框 + 微光标出（所有者 2026-12-31）
                marginHorizontal: theme.space('space_2'),
                borderColor: theme.color['action-primary'].value,
                boxShadow: `0px 0px 8px 2px ${theme.color['text-on-fill'].value}cc, 0px 0px 16px 3px ${theme.color['action-primary-pressed'].value}99`,
              } : undefined}
            >
              {ongoing ? (
                <View testID={`today-course-${index}-ongoing`} style={{ paddingHorizontal: theme.space('space_4'), paddingTop: theme.space('space_2'), alignItems: 'flex-start' }}>
                  <Badge text={`${t('square.today.ongoing')} · ${t('square.today.remaining', { n: Math.ceil((end ?? nowMin) - nowMin) })}`} tone="accent" />
                </View>
              ) : null}
            <ListItem
              testID={`today-course-${index}`}
              title={course.courseName ?? course.courseCode}
              subtitle={[
                t('tools.dashboard.courseLine', {
                  start: formatClockTime(course.startTime),
                  end: formatClockTime(course.endTime),
                  venue: course.venue ?? t('tools.dashboard.noVenue'),
                }),
                index === nextIndex && start !== null ? startsIn(Math.ceil(start - nowMin)) : '',
              ].filter(Boolean).join(' · ')}
              leading={<Text role="label" emphasis="strong" colorToken="text-primary">{formatClockTime(course.startTime)}</Text>}
              onPress={() => router.push('/tools/timetable')}
            />
              {start !== null && Math.abs(nowMin - start) <= CHECKIN_WINDOW_MIN ? (
                // 开课前后 15 分钟给「去签到」直达签到系统（⛔ 不自动签到）
                <View style={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_3'), alignItems: 'flex-start' }}>
                  <Button testID={`today-course-${index}-checkin`} label={t('square.today.checkin')} variant="primary" size="small" onPress={() => router.push('/system/checkin')} />
                </View>
              ) : null}
            </View>
            );
          })
        )}
      </View>

      {/* 待交：没同步只占一行；同步了且没有更多就不画 */}
      {!agenda.synced ? (
        <View testID="today-deadlines">
          <ListItem testID="today-moodle-sync" title={t('square.today.moodleUnsynced')} meta={t('square.today.moodleGo')} variant="nav" onPress={() => router.push('/system/moodle')} />
        </View>
      ) : dueLater.length > 0 ? (
        <View testID="today-deadlines" style={{ gap: theme.space('space_2') }}>
          <SectionHeader title={t('square.today.deadlines')} />
          {dueLater.map(deadlineRow)}
        </View>
      ) : dueToday.length === 0 ? (
        <View testID="today-deadlines" style={{ paddingHorizontal: theme.space('space_4') }}>
          <Text role="caption" colorToken="text-secondary">{t('square.today.noDeadlines')}</Text>
        </View>
      ) : null}
      {todos.data && todos.data.top.length > 0 ? (
        <View testID="today-todos" style={{ gap: theme.space('space_2') }}>
          <SectionHeader title={t('tools.dashboard.todos')} />
          {todos.data.top.map((todo) => (
            <ListItem key={todo.id} testID={`today-todo-${todo.id}`} title={todo.title} variant="select" selected={false}
              onToggleSelect={() => { void toggleTodo(todo.id).then(() => notifyTodosChanged()).catch(() => todos.reload()); }} />
          ))}
        </View>
      ) : null}
      </AccentScope>
      </Surface>
      {/* 常用入口（原型：时间轴之下的一排小卡，不再常驻在所有 Tab 上方） */}
      <SquareModuleEntries />
      <NewsCard />
      <HotTopicsCard />
      <HotPostCard />
    </PaneScrollView>
  );
}
