/** Moodle 各页共用的小件：类型图标、剩余时间、带链接的正文。 */
import * as React from 'react';
import { Text as RNText, View } from 'react-native';
import BookOpen from 'lucide-react-native/icons/book-open';
import CircleHelp from 'lucide-react-native/icons/circle-question-mark';
import FileText from 'lucide-react-native/icons/file-text';
import Folder from 'lucide-react-native/icons/folder';
import Link from 'lucide-react-native/icons/link';
import ListChecks from 'lucide-react-native/icons/list-checks';
import Megaphone from 'lucide-react-native/icons/megaphone';
import PencilLine from 'lucide-react-native/icons/pencil-line';
import Vote from 'lucide-react-native/icons/vote';

import { Icon, type IconComponent } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import type { Translate } from '@/i18n';

const TYPE_ICON: Record<string, IconComponent> = {
  forum: Megaphone, assign: PencilLine, quiz: ListChecks, resource: FileText, folder: Folder, page: BookOpen, url: Link, choice: Vote,
};

/** 类型只用图标说（原来每行一个大圆角标签，抢了标题的位置） */
export function MoodleTypeIcon({ type }: { type: string }): React.ReactElement {
  const theme = useTheme();
  const size = theme.space('space_8') + theme.space('space_1');
  return <View style={{ width: size, height: size, borderRadius: theme.radius('radius_medium'), alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.color['bg-brand-soft'].value }}>
    <Icon source={TYPE_ICON[type] ?? CircleHelp} size="body" tint="brand" />
  </View>;
}

const HOUR = 3_600_000;
/** 「剩 6 小时」；一天以内算紧急 */
export function moodleTimeLeft(dueAt: number, now: number, t: Translate): { text: string; urgent: boolean } {
  const left = dueAt - now;
  if (left <= 0) return { text: t('tools.moodle.left.overdue'), urgent: true };
  if (left < HOUR) return { text: t('tools.moodle.left.minutes', { n: Math.max(1, Math.floor(left / 60_000)) }), urgent: true };
  if (left < 24 * HOUR) return { text: t('tools.moodle.left.hours', { n: Math.floor(left / HOUR) }), urgent: true };
  return { text: t('tools.moodle.left.days', { n: Math.floor(left / (24 * HOUR)) }), urgent: false };
}

/** 状态小标签：红底只给真正紧急的 */
export function MoodleTag({ text, urgent = false, testID }: { text: string; urgent?: boolean; testID?: string }): React.ReactElement {
  const theme = useTheme();
  return <View testID={testID} style={{ borderRadius: theme.radius('radius_full'), paddingHorizontal: theme.space('space_2'), paddingVertical: theme.space('space_1'),
    borderWidth: theme.borderWidth('border_width_hairline'), borderColor: urgent ? theme.color['state-danger'].value : 'transparent',
    backgroundColor: urgent ? undefined : theme.color['bg-sunken'].value }}>
    <Text role="caption" emphasis={urgent ? 'strong' : 'regular'} colorToken={urgent ? 'text-danger' : 'text-secondary'} numberOfLines={1}>{text}</Text>
  </View>;
}

/** 结尾的标点不算地址的一部分 */
const URL_PATTERN = /(https:\/\/[^\s<>"'，。；、）)]*[^\s<>"'，。；、）).,;:!?])/;
/** 课程名里的代码拆出来：`BSC125 Probability (Group 2)` → 名字在上，代码在下 */
export function splitCourseName(name: string): { title: string; code: string | null } {
  const match = /^([A-Z]{2,5}\d{2,4}[A-Z]?)[\s:–-]+(.+)$/.exec(name.trim());
  return match ? { title: match[2], code: match[1] } : { title: name, code: null };
}

/** 老师写的长文：按空行分段，段间留白；`https://` 链接能点。 */
export function MoodleRichText({ text, onLink, testID }: { text: string; onLink: (url: string) => void; testID?: string }): React.ReactElement {
  const theme = useTheme();
  return <View testID={testID} style={{ gap: theme.space('space_4') }}>
    {text.split(/\n{2,}/).map((paragraph, index) => <Text key={index} role="reading" colorToken="text-primary">
      {paragraph.split(URL_PATTERN).map((part, at) => (at % 2 === 1
        ? <RNText key={at} accessibilityRole="link" onPress={() => onLink(part)} style={{ color: theme.color['text-brand'].value, textDecorationLine: 'underline' }}>{part}</RNText>
        : part))}
    </Text>)}
  </View>;
}
