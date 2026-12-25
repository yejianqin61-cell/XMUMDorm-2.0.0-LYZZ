import * as React from 'react';
import { ScrollView, View } from 'react-native';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import { onlineManager } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListItem } from '@/components/ui/ListItem';
import { LoadingState } from '@/components/ui/LoadingState';
import { Pressable } from '@/components/ui/Pressable';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { formatWhen } from '@/shared/time';
import { COURSE_ACCENTS } from '../timetableView';
import type { MoodleFailure } from './bridge';
import type { MoodleCourse, MoodleModule } from './contract';
import { moodleTimeLeft, MoodleTag, MoodleTypeIcon, splitCourseName } from './parts';
import type { MoodleSyncPhase, MoodleSyncSnapshot } from './sync';

/** The route owner fills these labels from the single application t function. */
export type MoodleWorkspaceLabels = {
  login: string; sync: string; cancel: string; clear: string; confirmSelection: string; chooseCourses: string;
  empty: string; original: string; unknownSection: string; maintenance: string; offline: string;
  phase: (value: MoodleSyncPhase) => string;
  connection: (value: 'updating' | 'connecting' | 'signed-out' | 'online', savedAt: number | null) => string;
  failure: (value: MoodleFailure) => string;
  moduleType: (value: string) => string;
};
export type MoodleDueItem = { key: string; courseId: number; module: MoodleModule; dueAt: number };
/** 首页「更多时间安排」里的一组：已过期 / 无截止 / 其他事件 */
export type MoodleDeadlineGroup = { key: string; title: string; items: { key: string; title: string; meta: string | null }[] };

/** 资源类合成一栏，否则「文件 / 文件夹 / 网页 / 链接」各占一个筛选 */
const RESOURCE_TYPES = ['resource', 'folder', 'page', 'url'];
const FILTERS: readonly { key: string; labelKey: MessageKey; types: readonly string[] }[] = [
  { key: 'forum', labelKey: 'tools.moodle.value.moduleType.forum', types: ['forum'] },
  { key: 'assign', labelKey: 'tools.moodle.value.moduleType.assign', types: ['assign'] },
  { key: 'resource', labelKey: 'tools.moodle.value.moduleType.resource', types: RESOURCE_TYPES },
  { key: 'quiz', labelKey: 'tools.moodle.value.moduleType.quiz', types: ['quiz'] },
  { key: 'choice', labelKey: 'tools.moodle.value.moduleType.choice', types: ['choice'] },
];

export type MoodleWorkspaceScreenProps = {
  labels: MoodleWorkspaceLabels;
  snapshot: MoodleSyncSnapshot;
  now: number;
  /** 正在看哪门课；`null` = 首页 */
  courseId: number | null;
  onCourse: (courseId: number | null) => void;
  due: readonly MoodleDueItem[];
  groups: readonly MoodleDeadlineGroup[];
  /** 截止提醒没排上的原因（没授权 / 只排了一部分）；正常时为 null，不打扰 */
  reminderNotice?: string | null;
  onLogin: () => void; onSync: () => void; onCancel: () => void; onClear: () => void;
  onChoose: (ids: number[]) => void;
  onModule: (courseId: number, module: MoodleModule) => void;
  maintenance?: boolean;
  /** 和学校页面的连接：没连上时显示的是上次的内容 */
  connection?: 'online' | 'updating' | 'connecting' | 'signed-out';
  /** 上次同步的时间（毫秒） */
  savedAt?: number | null;
};

/** Moodle 首页（待交 + 我的课程）与课程页（按周折叠）。线框由所有者 2026-12-25 批准。 */
export function MoodleWorkspaceScreen(props: MoodleWorkspaceScreenProps): React.ReactElement {
  const { snapshot, courseId } = props;
  const course = snapshot.phase === 'choosing' ? undefined : snapshot.data.courses.find((item) => item.id === courseId);
  return course ? <CoursePage key={course.id} {...props} course={course} /> : <HomePage {...props} />;
}

function useOnline(): boolean {
  return React.useSyncExternalStore((onStoreChange) => onlineManager.subscribe(() => onStoreChange()), () => onlineManager.isOnline(), () => true);
}

function HomePage({ labels, snapshot, now, onCourse, due, groups, onLogin, onSync, onCancel, onClear, onChoose, onModule,
  maintenance, connection = 'online', savedAt = null, reminderNotice = null }: MoodleWorkspaceScreenProps): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const online = useOnline();
  const [choice, setChoice] = React.useState({ generation: snapshot.data.generation, ids: snapshot.selectedIds });
  const draft = choice.generation === snapshot.data.generation ? choice.ids : snapshot.selectedIds;
  const [moreOpen, setMoreOpen] = React.useState(false);
  const choosing = snapshot.phase === 'choosing';
  const busy = snapshot.phase === 'loading-courses' || snapshot.phase === 'loading-objects';
  const { courses } = snapshot.data;
  const names = new Map(courses.map((course) => [course.id, splitCourseName(course.name).title]));
  const loginNeeded = snapshot.failure === 'expired' || snapshot.failure === 'wrong-origin' || connection === 'signed-out';
  const pad = { paddingHorizontal: theme.space('space_4') };

  return <ScrollView testID="moodle-workspace" contentContainerStyle={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_4'), gap: theme.space('space_4') }}>
    <View testID="moodle-section-status" style={{ gap: theme.space('space_2') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        <Text testID="moodle-phase" role="caption" colorToken="text-secondary" style={{ flex: 1 }}>
          {busy ? labels.phase(snapshot.phase) : labels.connection(connection, savedAt)}</Text>
        {busy ? <Button testID="moodle-cancel" label={labels.cancel} onPress={onCancel} variant="link" size="small" />
          : <IconButton testID="moodle-sync" Icon={RefreshCw} accessibilityLabel={labels.sync} onPress={onSync} />}
      </View>
      {!online ? <InlineNotice testID="moodle-offline" tone="warning" message={labels.offline} /> : null}
      {snapshot.failure ? <InlineNotice testID="moodle-failure" tone="danger"
        message={maintenance && !loginNeeded ? labels.maintenance : labels.failure(snapshot.failure)}
        actionLabel={loginNeeded ? labels.login : labels.sync} onAction={loginNeeded ? onLogin : onSync} />
        : loginNeeded ? <InlineNotice testID="moodle-signed-out" tone="warning" message={labels.failure('expired')} actionLabel={labels.login} onAction={onLogin} /> : null}
    </View>

    {choosing ? <Surface testID="moodle-section-choose" rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_3') }}>
      <Text role="headline" emphasis="strong">{labels.chooseCourses}</Text>
      {snapshot.candidates.length === 0 ? <EmptyState kind="noResult" testID="moodle-empty-candidates" title={labels.empty} actionLabel={labels.sync} onAction={onSync} /> : <>
        {snapshot.candidates.map((course) => <Checkbox key={course.id} testID={`moodle-select-${course.id}`}
          label={course.name} state={draft.includes(course.id) ? 'checked' : 'unchecked'}
          onPress={() => setChoice({ generation: snapshot.data.generation, ids: draft.includes(course.id)
            ? draft.filter((id) => id !== course.id) : [...draft, course.id] })} />)}
        <Button testID="moodle-confirm-selection" label={labels.confirmSelection} onPress={() => onChoose(draft)} />
      </>}
    </Surface> : courses.length === 0 ? (busy ? <LoadingState testID="moodle-courses-loading" />
      : <EmptyState kind="firstRun" testID="moodle-empty-courses" title={labels.empty} actionLabel={labels.sync} onAction={onSync} />) : <>
      <Surface testID="moodle-section-due" rounded="radius_large" style={{ paddingVertical: theme.space('space_3') }}>
        <View style={pad}><Text role="headline" emphasis="strong">{t('tools.moodle.due')}</Text></View>
        {due.length === 0 ? <Text testID="moodle-due-empty" role="body" colorToken="text-secondary" style={{ ...pad, paddingTop: theme.space('space_2') }}>{t('tools.moodle.dueEmpty')}</Text>
          : due.slice(0, 5).map((item) => {
            const left = moodleTimeLeft(item.dueAt, now, t);
            return <ListItem key={item.key} testID={`moodle-due-${item.key}`} leading={<MoodleTypeIcon type={item.module.type} />} title={item.module.name}
              subtitle={[names.get(item.courseId), formatWhen(item.dueAt, locale, { clock: true, now: new Date(now) })].filter(Boolean).join(' · ')}
              trailing={<MoodleTag text={left.text} urgent={left.urgent} />} onPress={() => onModule(item.courseId, item.module)} />;
          })}
        {reminderNotice && due.length > 0 ? <Text testID="moodle-reminder-status" role="caption" colorToken="text-secondary" style={{ ...pad, paddingTop: theme.space('space_2') }}>{reminderNotice}</Text> : null}
      </Surface>

      <View testID="moodle-section-courses" style={{ gap: theme.space('space_3') }}>
        <SectionHeader title={t('tools.moodle.myCourses')} actionLabel={t('tools.moodle.manage')} onActionPress={onSync} style={{ paddingHorizontal: 0 }} />
        {courses.map((course, index) => {
          const { title, code } = splitCourseName(course.name);
          const count = due.filter((item) => item.courseId === course.id).length;
          return <Pressable key={course.id} testID={`moodle-course-${course.id}`} onPress={() => onCourse(course.id)} contentAlign="stretch" accessibilityLabel={course.name}
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), padding: theme.space('space_4'),
              borderRadius: theme.radius('radius_large'), backgroundColor: theme.color['bg-surface'].value }}>
            <View style={{ width: theme.space('space_1'), alignSelf: 'stretch', borderRadius: theme.radius('radius_full'),
              backgroundColor: theme.color[COURSE_ACCENTS[index % COURSE_ACCENTS.length].fill].value }} />
            <View style={{ flex: 1, gap: theme.space('space_1') }}>
              <Text role="body" emphasis="strong" colorToken="text-primary">{title}</Text>
              {code ? <Text role="caption" colorToken="text-secondary">{code}</Text> : null}
            </View>
            {count > 0 ? <MoodleTag text={t('tools.moodle.dueCount', { n: count })} urgent /> : null}
            <Icon source={ChevronRight} size="body" tint="secondary" />
          </Pressable>;
        })}
      </View>

      {groups.length ? <Surface testID="moodle-section-more" rounded="radius_large" style={{ paddingVertical: theme.space('space_2') }}>
        <Fold testID="moodle-more" title={t('tools.moodle.moreDates')} open={moreOpen} onToggle={() => setMoreOpen((open) => !open)} />
        {moreOpen ? groups.map((group) => <View key={group.key} style={{ paddingBottom: theme.space('space_2') }}>
          <Text role="label" colorToken="text-secondary" style={{ ...pad, paddingTop: theme.space('space_2') }}>{group.title}</Text>
          {group.items.map((item) => <View key={item.key} style={{ ...pad, paddingVertical: theme.space('space_2') }}>
            <Text role="body">{item.title}</Text>
            {item.meta ? <Text role="caption" colorToken="text-secondary">{item.meta}</Text> : null}
          </View>)}
        </View>) : null}
      </Surface> : null}
    </>}
    <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' }}>
      <Button testID="moodle-login" label={labels.login} onPress={onLogin} variant="link" size="small" />
      <Button testID="moodle-clear" label={labels.clear} onPress={onClear} variant="link" size="small" />
    </View>
  </ScrollView>;
}

/** 可折叠的标题行 */
function Fold({ title, count, open, onToggle, testID }: { title: string; count?: number; open: boolean; onToggle: () => void; testID: string }): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  return <Pressable testID={testID} onPress={onToggle} contentAlign="stretch" accessibilityLabel={title} accessibilityState={{ expanded: open }}
    style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), minHeight: theme.touchTarget, paddingHorizontal: theme.space('space_4') }}>
    <View style={{ flex: 1 }}>
      <Text role="body" emphasis="strong" colorToken="text-primary">{title}</Text>
      {!open && count !== undefined ? <Text role="caption" colorToken="text-secondary">{t('tools.moodle.items', { n: count })}</Text> : null}
    </View>
    <Icon source={open ? ChevronUp : ChevronDown} size="body" tint="secondary" />
  </Pressable>;
}

function CoursePage({ labels, snapshot, now, course, onCourse, due, onModule }: MoodleWorkspaceScreenProps & { course: MoodleCourse }): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const [filter, setFilter] = React.useState('all');
  const state = snapshot.data.states.find((item) => item.courseId === course.id);
  const modules = (state?.modules ?? []).filter((module) => module.visible && module.userVisible);
  const filters = FILTERS.filter((item) => modules.some((module) => item.types.includes(module.type)));
  const types = FILTERS.find((item) => item.key === filter)?.types;
  const visible = types ? modules.filter((module) => types.includes(module.type)) : modules;
  const sections = [...(state?.sections ?? [])];
  for (const module of visible) if (!sections.some((section) => section.id === module.sectionId)) {
    sections.push({ id: module.sectionId, number: 0, title: labels.unknownSection, moduleIds: [], url: null, visible: true, current: false });
  }
  const filled = sections.filter((section) => visible.some((module) => module.sectionId === section.id));
  /** 默认展开：当前周 + 第一节（通常是公告）；学校没标当前周就全展开前三节 */
  const current = filled.find((section) => section.current);
  const defaults = current ? [filled[0]?.id, current.id] : filled.slice(0, 3).map((section) => section.id);
  const [toggled, setToggled] = React.useState<Record<number, boolean>>({});
  const dueOf = new Map(due.filter((item) => item.courseId === course.id).map((item) => [item.module.id, item.dueAt]));

  return <ScrollView testID="moodle-course" contentContainerStyle={{ paddingBottom: theme.space('space_6'), gap: theme.space('space_3') }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2'), paddingHorizontal: theme.space('space_2') }}>
      <IconButton testID="moodle-course-back" Icon={ArrowLeft} accessibilityLabel={t('action.back')} onPress={() => onCourse(null)} />
      <Text testID="moodle-current-course" role="headline" emphasis="strong" numberOfLines={2} style={{ flex: 1 }}>{splitCourseName(course.name).title}</Text>
    </View>
    {filters.length > 1 ? <UnderlineFilter testID="moodle-type" selectedKey={filter} onSelect={setFilter}
      options={[{ key: 'all', labelKey: 'tools.moodle.allTypes' }, ...filters.map(({ key, labelKey }) => ({ key, labelKey }))]} /> : null}
    <View testID="moodle-section-content" style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_3') }}>
      {filled.length === 0 ? <EmptyState testID="moodle-empty-modules" kind="firstRun" title={labels.empty} /> : null}
      {filled.map((section) => {
        const rows = visible.filter((module) => module.sectionId === section.id);
        // 筛了类型就是在找东西：全部展开，不用再一个个点
        const open = types ? true : toggled[section.id] ?? defaults.includes(section.id);
        return <Surface key={section.id} testID={`moodle-chapter-${section.id}`} rounded="radius_large" style={{ paddingVertical: theme.space('space_2') }}>
          <Fold testID={`moodle-chapter-toggle-${section.id}`} title={section.title} count={rows.length} open={open}
            onToggle={() => setToggled((value) => ({ ...value, [section.id]: !open }))} />
          {open ? rows.map((module) => {
            const dueAt = dueOf.get(module.id);
            const left = dueAt === undefined ? null : moodleTimeLeft(dueAt, now, t);
            return <ListItem key={module.id} testID={`moodle-module-${module.id}`} leading={<MoodleTypeIcon type={module.type} />} title={module.name}
              subtitle={dueAt === undefined ? labels.moduleType(module.type)
                : `${labels.moduleType(module.type)} · ${t('tools.moodle.dueAt', { time: formatWhen(dueAt, locale, { clock: true, now: new Date(now) }) })}`}
              trailing={left?.urgent ? <MoodleTag text={left.text} urgent /> : undefined} onPress={() => onModule(course.id, module)} />;
          }) : null}
        </Surface>;
      })}
    </View>
  </ScrollView>;
}
