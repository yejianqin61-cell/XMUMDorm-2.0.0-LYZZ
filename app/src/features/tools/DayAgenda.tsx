/**
 * 课表的日视图：一行一节课，空档直接写出来。左右滑换天。
 */
import * as React from 'react';
import { PanResponder, ScrollView, View } from 'react-native';

import { Badge } from '@/components/ui/Badge';
import { Pressable } from '@/components/ui/Pressable';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { formatClockTime } from '@/features/me/dashboard';
import { useI18n, type MessageKey } from '@/i18n';
import { DayNumber } from '@/proto/P11';
import type { TimetableMeeting, TimetableWeek } from './timetable';
import { clockMinutes, courseKey, type CourseAccent } from './timetableView';

/** 当天按时间排好的课，以及每节课前面空了多少分钟（纯函数） */
export function dayAgenda(meetings: readonly TimetableMeeting[]): readonly { meeting: TimetableMeeting; gapBefore: number }[] {
  const sorted = [...meetings].sort((a, b) => (clockMinutes(a.startTime) ?? 0) - (clockMinutes(b.startTime) ?? 0));
  let previousEnd: number | null = null;
  return sorted.map((meeting) => {
    const start = clockMinutes(meeting.startTime), end = clockMinutes(meeting.endTime);
    const gapBefore = previousEnd !== null && start !== null ? Math.max(0, start - previousEnd) : 0;
    if (end !== null) previousEnd = Math.max(previousEnd ?? 0, end);
    return { meeting, gapBefore };
  });
}

/** 「35 分钟后」「还剩 25 分钟」；不在今天、已经上完、或还远 → null */
export function useCourseStatus(): (meeting: TimetableMeeting, nowMinutes: number | null, ongoing?: boolean) => string | null {
  const { t } = useI18n();
  return (meeting, nowMinutes, ongoing = false) => {
    const start = clockMinutes(meeting.startTime), end = clockMinutes(meeting.endTime);
    if (nowMinutes === null || start === null) return null;
    const now = Math.floor(nowMinutes);
    // 跨午夜的课：昨晚开始的这会儿还在上；今晚开始的结束在明天
    if (end !== null && end < start && (ongoing || now >= start)) return t('square.today.remaining', { n: now < end ? end - now : end + 1440 - now });
    if (now < start) return start - now < 60 ? t('square.today.startsInMinutes', { n: start - now }) : t('square.today.startsInHours', { n: Math.round((start - now) / 60) });
    return end !== null && now < end ? t('square.today.remaining', { n: end - now }) : null;
  };
}

export function DayAgenda({ week, day, dayNumbers, today, nowMinutes, getCourseAccent, onSelectDay, onPressMeeting }: {
  week: TimetableWeek;
  day: number;
  dayNumbers: Readonly<Record<number, number>>;
  /** 今天是周几；正在看别的周时为 null */
  today: number | null;
  nowMinutes: number | null;
  getCourseAccent: (meeting: TimetableMeeting) => CourseAccent;
  onSelectDay: (day: number) => void;
  onPressMeeting: (meeting: TimetableMeeting) => void;
}): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const status = useCourseStatus();
  const latest = React.useRef({ day, onSelectDay });
  latest.current = { day, onSelectDay };
  const swipe = React.useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 2,
    onPanResponderRelease: (_event, gesture) => {
      const next = latest.current.day + (gesture.dx < 0 ? 1 : -1);
      if (next >= 1 && next <= 7) latest.current.onSelectDay(next);
    },
  })).current;
  const rows = dayAgenda(week.days[day] ?? []);
  const timeWidth = theme.space('space_12');
  // 只在下一节 / 正在上的那节标状态，不给每节都贴标签
  const live = day === today && nowMinutes !== null
    ? rows.find(({ meeting }) => (clockMinutes(meeting.endTime) ?? clockMinutes(meeting.startTime) ?? 0) > nowMinutes)?.meeting : undefined;

  return (
    <View testID="timetable-day" style={{ flex: 1, gap: theme.space('space_4') }} {...swipe.panHandlers}>
      <View style={{ flexDirection: 'row' }}>
        {[1, 2, 3, 4, 5, 6, 7].map((item) => (
          <Pressable key={item} testID={`timetable-day-${item}`} selected={item === day} onPress={() => onSelectDay(item)}
            accessibilityLabel={`${t(`weekday.${item}` as MessageKey)} ${dayNumbers[item] ?? ''}`}
            contentAlign="stretch" style={{ flex: 1, alignItems: 'center', gap: theme.space('space_1') }}>
            <Text role="caption" colorToken={item === today ? 'text-brand' : 'text-secondary'} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {t(`weekday.${item}` as MessageKey)}
            </Text>
            {dayNumbers[item] === undefined ? null : <DayNumber value={dayNumbers[item]} active={item === day} />}
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ gap: theme.space('space_3'), paddingBottom: theme.space('space_6') }}>
        {rows.length === 0 ? (
          <Text testID="timetable-day-empty" role="body" colorToken="text-secondary" align="center" style={{ paddingVertical: theme.space('space_12') }}>
            {t('timetable.dayEmpty')}
          </Text>
        ) : rows.map(({ meeting, gapBefore }, index) => {
          const accent = getCourseAccent(meeting);
          const label = meeting === live ? status(meeting, nowMinutes) : null;
          return (
            <React.Fragment key={`${courseKey(meeting)}:${meeting.startTime ?? ''}:${index}`}>
              {gapBefore >= 30 ? (
                <Text role="caption" colorToken="text-muted" style={{ marginLeft: timeWidth + theme.space('space_3') }}>
                  {gapBefore < 60 ? t('timetable.gapMinutes', { n: gapBefore }) : t('timetable.gapHours', { n: Math.round(gapBefore / 30) / 2 })}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
                <View style={{ width: timeWidth, alignItems: 'flex-end', paddingTop: theme.space('space_3') }}>
                  <Text role="label" emphasis="strong" maxFontSizeMultiplier={1.2}>{formatClockTime(meeting.startTime)}</Text>
                  <Text role="caption" colorToken="text-secondary" maxFontSizeMultiplier={1.2}>{formatClockTime(meeting.endTime)}</Text>
                </View>
                <Pressable testID={`timetable-day-course-${index}`} onPress={() => onPressMeeting(meeting)} contentAlign="stretch"
                  accessibilityLabel={[meeting.courseName ?? meeting.courseCode, formatClockTime(meeting.startTime), meeting.venue].filter(Boolean).join('，')}
                  style={{ flex: 1, flexDirection: 'row', gap: theme.space('space_3'), padding: theme.space('space_4'),
                    borderRadius: theme.radius('radius_large'), backgroundColor: theme.color['bg-surface'].value }}>
                  <View style={{ width: theme.space('space_1'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color[accent.fill].value }} />
                  <View style={{ flex: 1, gap: theme.space('space_1') }}>
                    <Text role="body" emphasis="strong" colorToken="text-primary">{meeting.courseName ?? meeting.courseCode}</Text>
                    <Text role="caption" colorToken="text-secondary">{[meeting.venue ?? t('timetable.noVenue'), meeting.lecturer].filter(Boolean).join(' · ')}</Text>
                    {label ? <View style={{ alignItems: 'flex-start' }}><Badge text={label} tone="accent" /></View> : null}
                  </View>
                </Pressable>
              </View>
            </React.Fragment>
          );
        })}
      </ScrollView>
    </View>
  );
}
