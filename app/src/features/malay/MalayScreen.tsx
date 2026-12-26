/** 马来语首页（线框 2026-12-25）：课程 / 词汇 / 练习。 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Volume2 from 'lucide-react-native/icons/volume-2';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ListItem } from '@/components/ui/ListItem';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { LoadingState } from '@/components/ui/LoadingState';
import { Pressable } from '@/components/ui/Pressable';
import { ProgressBar } from '@/components/ui/Progress';
import { Screen } from '@/components/ui/Screen';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { UNITS } from '../../../../shared/malay/data/course';
import { uLabel, vTextOf } from '../../../../shared/malay/engine/merge';
import { summary } from '../../../../shared/malay/engine/practice';
import { buildLessons, currentLesson, isUnlocked } from '../../../../shared/malay/engine/questions';
import { speak } from './audio';
import { useProgress, type Progress as State } from './store';

type Tab = 'path' | 'vocab' | 'practice';
type Unit = { id: string; title: string; vocab: { ms: string; zh: string }[] };
type Word = { key: string; unit: Unit; ms: string };

const WORDS: Word[] = (UNITS as Unit[]).flatMap((unit) => unit.vocab.filter((v) => v.ms && v.zh).map((v) => ({ key: `${unit.id}-${v.ms}`, unit, ms: v.ms })));
const MODES: { mode: string; label: MessageKey }[] = [
  { mode: 'mix', label: 'malay.mode.mix' }, { mode: 'wrong', label: 'malay.mode.wrong' },
  { mode: 'confuse', label: 'malay.mode.confuse' }, { mode: 'review', label: 'malay.mode.review' },
];

export const openLesson = (id: string) => `/tools/malay/lesson?id=${id}`;

export function MalayScreen(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const state = useProgress();
  const [tab, setTab] = React.useState<Tab>('path');
  const next = state ? currentLesson(state.done) as { id: string } : null;
  return (
    <Screen testID="screen-malay" titleKey="malay.title" bottomMode="own"
      footer={tab === 'path' && next ? <View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2') }}>
        <Button testID="malay-continue" fullWidth label={t('malay.continue')} onPress={() => router.push(openLesson(next.id) as never)} />
      </View> : undefined}>
      {!state ? <LoadingState testID="malay-loading" /> : <>
        <View style={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_2'), gap: theme.space('space_1') }}>
          <Text testID="malay-streak" role="caption" colorToken="text-secondary">{t('malay.streak', { n: state.streak, xp: state.xp })}</Text>
          <SegmentedControl testID="malay-tab" value={tab} onChange={(value) => setTab(value as Tab)}
            options={[{ value: 'path', label: t('malay.tab.path') }, { value: 'vocab', label: t('malay.tab.vocab') }, { value: 'practice', label: t('malay.tab.practice') }]} />
        </View>
        {tab === 'path' ? <Path state={state} /> : tab === 'vocab' ? <Words /> : <Practice state={state} />}
      </>}
    </Screen>
  );
}

function Path({ state }: { state: State }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  return (
    <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
      {(UNITS as Unit[]).map((unit, index) => {
        const lessons = buildLessons(unit, index) as { id: string }[];
        const done = lessons.filter((lesson) => state.done[lesson.id]).length;
        const next = lessons.find((lesson) => !state.done[lesson.id]) ?? lessons[0];
        const open = isUnlocked(next.id, state.done) as boolean;
        return (
          <Pressable key={unit.id} testID={`malay-unit-${unit.id}`} disabled={!open} accessibilityRole="button"
            accessibilityState={{ disabled: !open }} accessibilityLabel={unit.title} contentAlign="stretch" onPress={() => router.push(openLesson(next.id) as never)}>
            <Surface rounded="radius_large" padding="space_4" style={{ gap: theme.space('space_2'), opacity: open ? 1 : 0.5 }}>
              <Text role="headline" emphasis="strong">{uLabel(unit, locale === 'en') as string}</Text>
              <Text role="caption" colorToken="text-muted">{`${unit.title} · ${t('malay.lessons', { done, total: lessons.length })}`}</Text>
              <ProgressBar value={done / lessons.length} thickness="space_2" />
            </Surface>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function Words(): React.ReactElement {
  const { t, locale } = useI18n();
  const { pagination } = useListPagination({ scope: { primaryTab: 'tools', secondaryTab: 'malay-vocab' }, initial: { hasMore: false } });
  return (
    <ListScreen testID="malay-words" data={WORDS} keyExtractor={(word) => word.key} pagination={pagination}
      onRefresh={() => {}} onEndReached={() => {}}
      labels={{ empty: { kind: 'firstRun', title: t('malay.tab.vocab') }, errorActionLabel: t('action.retry'), endLabel: t('screen.list.end') }}
      renderItem={(word) => <ListItem testID={`malay-word-${word.key}`} title={word.ms}
        subtitle={`${vTextOf(word.unit, word.ms, locale === 'en') as string} · ${uLabel(word.unit, locale === 'en') as string}`}
        trailing={<Icon source={Volume2} size="body" tint="brand" />} onPress={() => speak(word.ms)} />} />
  );
}

function Practice({ state }: { state: State }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const counts = React.useMemo(() => {
    const data = summary(state.stats, Date.now()) as { wrong: unknown[]; pairs: unknown[]; due: unknown[] };
    return { wrong: data.wrong.length, confuse: data.pairs.length, review: data.due.length } as Record<string, number>;
  }, [state.stats]);
  return (
    <ScrollView contentContainerStyle={{ paddingVertical: theme.space('space_2') }}>
      {MODES.map((item) => <ListItem key={item.mode} testID={`malay-mode-${item.mode}`} title={t(item.label)}
        meta={item.mode === 'mix' ? undefined : String(counts[item.mode] ?? 0)} disabled={item.mode !== 'mix' && !counts[item.mode]}
        onPress={() => router.push(openLesson(`pr-${item.mode}`) as never)} />)}
    </ScrollView>
  );
}
