/**
 * 课程详情半屏弹窗（`T-02` 课表页）
 *
 * 所有者 2026-10-18：「点击这个卡片，下方会弹起弹窗半页面，展示所有的这门课的信息」。
 *
 * 分工：
 *   - 容器是 `O06 BottomSheet`（遮罩 / 关闭 / 半屏 / insets 都是它的事）；
 *   - 本文件只负责**课程字段怎么排**；数据全部来自已加载的本周课表，⛔ 不新增取数。
 *
 * 字段口径（`TimetableMeeting` 能给的就这些，⛔ 不编造没有的字段）：
 *   时间 → 地点 → 教师 → 本周其他时段；缺的字段不占行，⛔ 不让 `null` 漏到界面上。
 */

import * as React from 'react';
import { View } from 'react-native';

import Clock from 'lucide-react-native/icons/clock';
import MapPin from 'lucide-react-native/icons/map-pin';
import UserRound from 'lucide-react-native/icons/user-round';

import { BottomSheet } from '@/components/ui/BottomSheet';
import { Icon, type IconComponent } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { formatClockTime } from '@/features/me/dashboard';
import type { TimetableMeeting } from './timetable';
import type { CourseAccent } from './timetableView';

export type CourseInfoSheetProps = {
  /** 选中课程的一段；`null` = 关闭 */
  meeting: TimetableMeeting | null;
  /** 同一课程本周的所有时段（含选中的这段） */
  occurrences: readonly TimetableMeeting[];
  /** 课程色（与卡片一致） */
  accent: CourseAccent;
  onClose: () => void;
  /** 底部安全区（由宿主从 Screen 取；⛔ 本文件不自读 insets） */
  bottomInset?: number;
  testID?: string;
};

function InfoRow({ icon, value, note, testID }: { icon: IconComponent; value: string; note: string; testID: string }): React.ReactElement {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
      <View style={{ width: theme.space('space_8') + theme.space('space_1'), height: theme.space('space_8') + theme.space('space_1'),
        borderRadius: theme.radius('radius_medium'), backgroundColor: theme.color['bg-brand-soft'].value, alignItems: 'center', justifyContent: 'center' }}>
        <Icon source={icon} size="body" tint="brand" />
      </View>
      <View style={{ flex: 1 }}>
        <Text role="body" emphasis="strong" colorToken="text-primary" testID={testID}>{value}</Text>
        <Text role="caption" colorToken="text-secondary">{note}</Text>
      </View>
    </View>
  );
}

export function CourseInfoSheet({
  meeting,
  occurrences,
  accent,
  onClose,
  bottomInset = 0,
  testID = 'course-sheet',
}: CourseInfoSheetProps): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();

  if (meeting === null) {
    return (
      <BottomSheet visible={false} onClose={onClose} closeLabel={t('action.close')} testID={testID}>
        <View />
      </BottomSheet>
    );
  }

  const name = meeting.courseName ?? meeting.courseCode;
  const code = meeting.courseCode;
  const venue = meeting.venue ?? t('timetable.noVenue');
  const start = formatClockTime(meeting.startTime);
  const end = formatClockTime(meeting.endTime);
  const time = [start, end].filter(Boolean).join('–');
  const weekday = meeting.dayOfWeek >= 1 && meeting.dayOfWeek <= 7
    ? t(`weekday.${meeting.dayOfWeek}` as MessageKey)
    : '';
  /** 本周其他时段（⛔ 不把正在看的这节再列一遍） */
  // 按内容比：后台刷新后是新对象，按引用比会把当前这节又列一遍
  const others = occurrences.filter((item) => item.dayOfWeek !== meeting.dayOfWeek
    || item.startTime !== meeting.startTime || item.venue !== meeting.venue);

  return (
    <BottomSheet
      visible
      onClose={onClose}
      closeLabel={t('action.close')}
      bottomInset={bottomInset}
      title={name}
      testID={testID}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        {/* 课程身份色：与卡片同色，让人一眼认出"点的是哪门课" */}
        <View style={{ width: theme.space('space_8'), height: theme.space('space_1'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color[accent.fill].value }} />
        <Text role="label" colorToken="text-secondary" testID={`${testID}-code`}>
          {[code, meeting.credit === null ? '' : t('timetable.sheet.credits', { n: meeting.credit })].filter(Boolean).join(' · ')}
        </Text>
      </View>

      {/* 没有的信息不占一行「未标注」 */}
      <View style={{ gap: theme.space('space_4') }}>
        <InfoRow icon={Clock} value={[weekday, time].filter(Boolean).join(' ')} note={t('timetable.sheet.time')} testID={`${testID}-time`} />
        <InfoRow icon={MapPin} value={venue} note={t('timetable.sheet.venue')} testID={`${testID}-venue`} />
        {meeting.lecturer ? <InfoRow icon={UserRound} value={meeting.lecturer} note={t('timetable.sheet.lecturer')} testID={`${testID}-lecturer`} /> : null}
      </View>

      {others.length ? <View style={{ gap: theme.space('space_2') }}>
        <Text role="label" emphasis="strong" colorToken="text-primary">{t('timetable.sheet.occurrences')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space('space_2') }}>
          {others.map((item, index) => (
            <View key={`${item.dayOfWeek}-${item.startTime ?? ''}-${index}`} testID={`${testID}-occurrence-${index}`}
              style={{ paddingVertical: theme.space('space_1'), paddingHorizontal: theme.space('space_3'), borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['bg-sunken'].value }}>
              <Text role="caption" colorToken="text-primary">
                {[item.dayOfWeek >= 1 && item.dayOfWeek <= 7 ? t(`weekday.${item.dayOfWeek}` as MessageKey) : '', formatClockTime(item.startTime)].filter(Boolean).join(' ')
                  + (item.venue ? ` · ${item.venue}` : '')}
              </Text>
            </View>
          ))}
        </View>
      </View> : null}
    </BottomSheet>
  );
}
