/** 学习日历（线框 SC-02，issue 229）：上面月历，下面选中那天的清单。Moodle 页面本身不改。 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';

import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListItem } from '@/components/ui/ListItem';
import { Pressable } from '@/components/ui/Pressable';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { holidaysOn, localYmd, monthGrid, shiftMonth, parseMonth } from '../../../../shared/utils/studyCalendar';
import { useCalendarDeadlines, useCalendarTodos, useMonthClasses } from './calendarData';

type Cell = { ymd: string; day: number; inMonth: boolean };

export function CalendarScreen(): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  const [now] = React.useState(() => Date.now());
  const today = localYmd(new Date(now)) as string;
  const [selected, setSelected] = React.useState(today);
  const [month, setMonth] = React.useState(() => parseMonth(today) as { year: number; monthIndex: number });
  const cells = React.useMemo(() => monthGrid(month.year, month.monthIndex) as Cell[], [month]);
  const { todos, failed, reload } = useCalendarTodos();
  const classes = useMonthClasses(cells, session.isSignedIn);
  const moodle = useCalendarDeadlines(now);

  const holidayName = (ymd: string) => (holidaysOn(ymd) as { nameZh: string; nameEn: string }[]).map((h) => (locale === 'en' ? h.nameEn : h.nameZh));
  const todosOn = (ymd: string) => todos.filter((todo) => todo.dueDate?.slice(0, 10) === ymd);
  const deadlinesOn = (ymd: string) => moodle.deadlines.filter((item) => item.ymd === ymd);

  const move = (delta: number) => {
    const next = shiftMonth(month.year, month.monthIndex, delta) as { year: number; monthIndex: number };
    setMonth(next);
    setSelected(`${next.year}-${String(next.monthIndex + 1).padStart(2, '0')}-01`);
  };

  const dayClasses = classes.onDay(selected);
  const dayTodos = todosOn(selected);
  const dayDeadlines = deadlinesOn(selected);
  const dayHolidays = holidayName(selected);
  const empty = dayClasses.length + dayTodos.length + dayDeadlines.length + dayHolidays.length === 0;

  return <Screen testID="screen-calendar" titleKey="calendar.title" bottomMode="own">
    <ScrollView contentContainerStyle={{ paddingBottom: theme.space('space_6'), gap: theme.space('space_2') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_3') }}>
        <IconButton testID="calendar-prev" Icon={ChevronLeft} accessibilityLabel={t('calendar.prev')} onPress={() => move(-1)} />
        <Text testID="calendar-month" role="headline" emphasis="strong">{`${month.year}-${String(month.monthIndex + 1).padStart(2, '0')}`}</Text>
        <IconButton testID="calendar-next" Icon={ChevronRight} accessibilityLabel={t('calendar.next')} onPress={() => move(1)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: theme.space('space_2') }}>
        {cells.map((cell) => {
          const marks = [
            classes.onDay(cell.ymd).length ? t('calendar.markClass') : '',
            todosOn(cell.ymd).length + deadlinesOn(cell.ymd).length ? t('calendar.markTodo') : '',
            holidayName(cell.ymd).length ? t('calendar.markHoliday') : '',
          ].join('');
          const chosen = cell.ymd === selected;
          return <Pressable key={cell.ymd} testID={`calendar-day-${cell.ymd}`} accessibilityRole="button" accessibilityLabel={`${cell.ymd} ${marks}`}
            accessibilityState={{ selected: chosen }} onPress={() => setSelected(cell.ymd)}
            style={{ width: '14.28%', minHeight: theme.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius('radius_medium'),
              borderWidth: theme.borderWidth('border_width_hairline'), borderColor: cell.ymd === today ? theme.color['border-strong'].value : 'transparent',
              backgroundColor: chosen ? theme.color['bg-input'].value : undefined }}>
            <Text role="body" emphasis={chosen ? 'strong' : undefined} colorToken={cell.inMonth ? 'text-primary' : 'text-muted'}>{String(cell.day)}</Text>
            <Text role="caption" colorToken="text-muted">{marks || ' '}</Text>
          </Pressable>;
        })}
      </View>

      {failed ? <InlineNotice testID="calendar-todos-failed" tone="warning" message={t('calendar.todosFailed')} /> : null}
      {failed ? <Button testID="calendar-retry" variant="link" label={t('action.retry')} onPress={reload} /> : null}
      {classes.partial ? <InlineNotice testID="calendar-partial" tone="warning" message={t('calendar.partial')} /> : null}
      {session.isSignedIn ? null : <InlineNotice testID="calendar-guest" tone="info" message={t('calendar.guest')} />}

      <SectionHeader title={selected} />
      {dayHolidays.map((name) => <ListItem key={name} testID="calendar-holiday" title={name} meta={t('calendar.holiday')} />)}
      {dayClasses.map((row) => <ListItem key={row.key} testID={`calendar-class-${row.key}`} title={row.name} subtitle={row.venue || undefined}
        meta={`${row.start}–${row.end}`} onPress={() => router.push('/tools/timetable')} />)}
      {dayDeadlines.map((item) => <ListItem key={item.key} testID={`calendar-deadline-${item.key}`} title={item.title} subtitle={item.courseName || undefined}
        meta={`Moodle ${item.clock}`} variant="nav" onPress={() => router.push('/system/moodle')} />)}
      {dayTodos.map((todo) => <ListItem key={todo.id} testID={`calendar-todo-${todo.id}`} title={todo.title}
        meta={todo.completed ? t('calendar.done') : todo.dueTime?.slice(0, 5) ?? t('calendar.todo')} variant="nav" onPress={() => router.push(`/tools/todos/${todo.id}` as never)} />)}
      {empty ? <Text testID="calendar-empty" role="body" colorToken="text-muted" style={{ paddingHorizontal: theme.space('space_4') }}>{t('calendar.empty')}</Text> : null}
      {moodle.synced ? null : <Button testID="calendar-sync" variant="link" label={t('calendar.syncMoodle')} onPress={() => router.push('/system/moodle')} />}
      <View style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_2') }}>
        <Button testID="calendar-add" fullWidth label={t('calendar.add')} onPress={() => router.push('/tools/todos/new')} />
        <Button testID="calendar-all" variant="link" label={t('calendar.all')} onPress={() => router.push('/tools/todos')} />
      </View>
    </ScrollView>
  </Screen>;
}
