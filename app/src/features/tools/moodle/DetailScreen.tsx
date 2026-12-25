import * as React from 'react';
import { ScrollView, View } from 'react-native';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import Circle from 'lucide-react-native/icons/circle';
import FileText from 'lucide-react-native/icons/file-text';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { Pressable } from '@/components/ui/Pressable';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { formatWhen } from '@/shared/time';
import type { MoodleDetail, MoodleFile, MoodlePost } from './detail';
import { MoodleRichText, moodleTimeLeft } from './parts';

export type MoodleDetailLabels = {
  back: string; original: string; empty: string; locked: string; fileUnknown: string;
  submissionStatus: (value: 'submitted' | 'draft' | 'reopened' | 'unknown') => string;
  gradingStatus: (value: 'graded' | 'not-graded' | 'unknown') => string;
  moduleType: (value: string) => string;
  formatTime: (value: number) => string;
  fileMetadata: (file: MoodleFile) => string;
};

/** 页内标题行：返回 + 是什么 + 去学校原页 */
export function MoodleDetailHeader({ title, labels, onBack, onOriginal }: {
  title: string; labels: Pick<MoodleDetailLabels, 'back' | 'original'>; onBack: () => void; onOriginal?: () => void;
}): React.ReactElement {
  const theme = useTheme();
  return <View testID="moodle-detail-header" style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2'), paddingHorizontal: theme.space('space_2') }}>
    <IconButton testID="moodle-detail-back" Icon={ArrowLeft} accessibilityLabel={labels.back} onPress={onBack} />
    <Text role="body" emphasis="strong" colorToken="text-primary" numberOfLines={1} style={{ flex: 1 }}>{title}</Text>
    {onOriginal ? <Button testID="moodle-detail-original" label={labels.original} variant="link" size="small" onPress={onOriginal} /> : null}
  </View>;
}

/** 公告、帖子、作业、文件、投票、网页各有自己的版式；不渲染学校的 HTML，也不自动发请求。 */
export function MoodleDetailScreen({ detail, labels, onBack, onOriginal, onDiscussion, onLink, title = '', dueAt = null, now }: {
  detail: MoodleDetail; labels: MoodleDetailLabels; onBack: () => void;
  onOriginal: (url: string) => void; onDiscussion: (url: string) => void;
  /** 正文里的站外链接 */
  onLink: (url: string) => void;
  /** Module name; the detail payload carries no title of its own. */
  title?: string;
  /** 截止时间（来自日程，不解析页面文字） */
  dueAt?: number | null;
  now: number;
}): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const reading = detail.kind === 'discussion' || detail.kind === 'page';
  const gap = theme.space('space_4');

  /** 附件整块可点 */
  const fileRow = (file: MoodleFile, key: string) => <Pressable key={key} testID={`moodle-file-${key}`} contentAlign="stretch" onPress={() => onOriginal(file.url)}
    accessibilityLabel={`${file.name}，${labels.original}`}
    style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), padding: theme.space('space_3'),
      borderRadius: theme.radius('radius_medium'), backgroundColor: theme.color['bg-sunken'].value }}>
    <Icon source={FileText} size="body" tint="brand" />
    <View style={{ flex: 1 }}>
      <Text role="body" emphasis="strong" numberOfLines={2}>{file.name}</Text>
      {file.mimeType === null && file.size === null ? null : <Text role="caption" colorToken="text-secondary">{labels.fileMetadata(file)}</Text>}
    </View>
    <Icon source={ChevronRight} size="body" tint="secondary" />
  </Pressable>;
  const files = (list: readonly MoodleFile[], prefix: string, testID: string) => (list.length ? <View testID={testID} style={{ gap: theme.space('space_2') }}>
    <Text role="label" emphasis="strong">{t('tools.moodle.attachments')}</Text>
    {list.map((file, index) => fileRow(file, `${prefix}-${index}`))}
  </View> : null);
  const intro = detail.description ? <Surface testID="moodle-description" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_3') }}>
    {detail.kind === 'assign' ? <Text role="label" emphasis="strong">{t('tools.moodle.requirements')}</Text> : null}
    <MoodleRichText text={detail.description} onLink={onLink} />
  </Surface> : null;
  const heading = <Text role="headline" emphasis="strong" colorToken="text-primary">{title}</Text>;

  const post = (item: MoodlePost, index: number) => <View key={item.id} testID={`moodle-post-${item.id}`}
    style={{ gap, ...(index > 0 ? { paddingTop: gap, borderTopWidth: theme.borderWidth('border_width_hairline'), borderTopColor: theme.color['border-subtle'].value } : null) }}>
    {item.title && (index === 0 || !/^re:/i.test(item.title)) ? <Text role={index === 0 ? 'headline' : 'body'} emphasis="strong" colorToken="text-primary">{item.title}</Text> : null}
    {item.author || item.createdAt ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
      <Avatar size="space_8" fallbackText={item.author ?? undefined} />
      <View style={{ flex: 1 }}>
        {item.author ? <Text role="label" emphasis="strong" colorToken="text-primary">{item.author}</Text> : null}
        {item.createdAt ? <Text role="caption" colorToken="text-secondary">{labels.formatTime(Date.parse(item.createdAt))}</Text> : null}
      </View>
    </View> : null}
    <MoodleRichText text={item.body} onLink={onLink} />
    {files(item.attachments, String(item.id), `moodle-post-files-${item.id}`)}
  </View>;

  const left = dueAt === null ? null : moodleTimeLeft(dueAt, now, t);
  const action = detail.kind === 'assign' ? t('tools.moodle.goSubmit') : detail.kind === 'choice' ? t('tools.moodle.goVote') : null;

  return <View testID="moodle-detail" style={{ flex: 1, backgroundColor: reading ? theme.color['bg-surface'].value : undefined }}>
    <MoodleDetailHeader title={reading ? labels.moduleType(detail.kind === 'page' ? 'page' : 'forum') : labels.moduleType(detail.kind)} labels={labels} onBack={onBack} onOriginal={() => onOriginal(detail.url)} />
    <ScrollView contentContainerStyle={{ padding: gap, paddingBottom: theme.space('space_8'), gap: reading ? theme.space('space_6') : gap }}>
      {detail.kind === 'discussion' ? detail.posts.map(post) : heading}
      {detail.kind === 'page' ? <MoodleRichText testID="moodle-page" text={detail.body} onLink={onLink} /> : null}

      {detail.kind === 'assign' ? <>
        {dueAt !== null && left ? <Surface testID="moodle-due-card" rounded="radius_large" padding="space_4" bordered={left.urgent ? 'subtle' : 'none'}
          style={{ flexDirection: 'row', alignItems: 'center', ...(left.urgent ? { borderColor: theme.color['state-danger'].value } : null) }}>
          <View style={{ flex: 1 }}>
            <Text role="caption" colorToken="text-secondary">{t('tools.moodle.dueLabel')}</Text>
            <Text role="headline" emphasis="strong">{formatWhen(dueAt, locale, { clock: true, now: new Date(now) })}</Text>
          </View>
          <Text role="body" emphasis="strong" colorToken={left.urgent ? 'text-danger' : 'text-secondary'}>{left.text}</Text>
        </Surface> : detail.activityDates ? <Text role="body" colorToken="text-secondary">{detail.activityDates}</Text> : null}
        <Surface testID="moodle-assign" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_3') }}>
          <View style={{ flexDirection: 'row' }}>
            {([[t('tools.moodle.submission'), labels.submissionStatus(detail.submission)], [t('tools.moodle.grading'), labels.gradingStatus(detail.grading)]] as const)
              .map(([name, value]) => <View key={name} style={{ flex: 1, alignItems: 'center', gap: theme.space('space_1') }}>
                <Text role="caption" colorToken="text-secondary">{name}</Text>
                <Text role="body" emphasis="strong">{value}</Text>
              </View>)}
          </View>
          {detail.locked ? <Text role="caption" colorToken="text-warning" align="center">{labels.locked}</Text> : null}
        </Surface>
      </> : null}
      {intro}
      {detail.kind === 'assign' ? <>
        {files(detail.attachments, 'assign', 'moodle-assign-files')}
        {detail.rows.length ? <Surface testID="moodle-assign-rows" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_3') }}>
          <Text role="label" emphasis="strong">{t('tools.moodle.moreInfo')}</Text>
          {detail.rows.map((row, index) => <View key={index}>
            <Text role="caption" colorToken="text-secondary">{row.label}</Text>
            <Text role="body">{row.value}</Text>
          </View>)}
        </Surface> : null}
      </> : null}

      {detail.kind === 'forum' ? detail.announcements.length === 0
        ? <EmptyState kind="firstRun" testID="moodle-empty-original" title={labels.empty} />
        : <Surface testID="moodle-forum" rounded="radius_large" style={{ paddingVertical: theme.space('space_1') }}>
          {detail.announcements.map((row) => <ListItem key={row.id} testID={`moodle-discussion-${row.id}`} title={row.title} subtitle={row.author ?? undefined}
            leading={<Avatar size="space_8" fallbackText={row.author ?? undefined} />}
            trailing={row.pinned ? <Badge text={t('tools.moodle.pinned')} tone="neutral" /> : undefined} onPress={() => onDiscussion(row.url)} />)}
        </Surface> : null}
      {detail.kind === 'folder' ? detail.files.length ? <View testID="moodle-folder" style={{ gap: theme.space('space_2') }}>
        {detail.files.map((file, index) => fileRow(file, `folder-${index}`))}
      </View> : <EmptyState kind="firstRun" testID="moodle-empty-folder" title={labels.empty} /> : null}
      {detail.kind === 'resource' ? detail.file ? <View testID="moodle-resource">{fileRow(detail.file, 'resource-0')}</View>
        : <EmptyState kind="broken" title={labels.fileUnknown} actionLabel={labels.original} onAction={() => onOriginal(detail.url)} /> : null}
      {detail.kind === 'choice' ? <>
        {detail.answered ? <Surface testID="moodle-choice-answered" rounded="radius_large" padding="space_4"><Text role="body" emphasis="strong">{detail.answered}</Text></Surface> : null}
        {detail.options.length ? <Surface testID="moodle-choice" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_4') }}>
          <Text role="caption" colorToken="text-secondary">{t(detail.multiple ? 'tools.moodle.choiceMany' : 'tools.moodle.choiceOne')}</Text>
          {detail.options.map((option, index) => <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
            <Icon source={option.selected ? CircleCheck : Circle} size="body" tint={option.selected ? 'brand' : 'secondary'} />
            <Text role="body" emphasis={option.selected ? 'strong' : 'regular'} colorToken={option.disabled ? 'text-secondary' : 'text-primary'} style={{ flex: 1 }}>{option.text}</Text>
          </View>)}
        </Surface> : null}
      </> : null}
    </ScrollView>
    {action ? <View style={{ padding: gap, paddingTop: theme.space('space_2') }}>
      <Button testID="moodle-detail-action" label={action} onPress={() => onOriginal(detail.url)} />
    </View> : null}
  </View>;
}
