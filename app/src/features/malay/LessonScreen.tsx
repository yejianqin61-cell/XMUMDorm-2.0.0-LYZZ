/** 一节课（线框 2026-12-25）：上面进度和剩余机会，中间题目，下面一个主按钮。 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Volume2 from 'lucide-react-native/icons/volume-2';
import X from 'lucide-react-native/icons/x';

import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { LoadingState } from '@/components/ui/LoadingState';
import { Pressable } from '@/components/ui/Pressable';
import { ProgressBar } from '@/components/ui/Progress';
import { Screen } from '@/components/ui/Screen';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { gqOf, grammarOf, sText, uDesc, uLabel, unitOfMs, vTextOf } from '../../../../shared/malay/engine/merge';
import { buildLesson } from '../../../../shared/malay/engine/practice';
import { isUnlocked, lessonById, nextLessonAfter, seeded, shuffle } from '../../../../shared/malay/engine/questions';
import { speak } from './audio';
import { answered, settle, updateProgress, useProgress } from './store';

type Unit = { id: string; title: string; vocab: { ms: string }[]; sentences: unknown[] };
export type Step = {
  type: 'intro' | 'prIntro' | 'grammar' | 'mcq' | 'match' | 'arrange' | 'listen' | 'speak';
  unit?: Unit; kind?: 'vocab' | 'gq'; ms?: string; opts?: string[]; a?: number; gqIdx?: number; count?: number;
  msList?: string[]; sMs?: string; tokens?: string[]; answer?: string; optMs?: string[];
};
type Lesson = { id: string; unit: Unit | null; steps: Step[]; practice?: boolean };

export function loadLesson(id: string, stats: unknown): Lesson | null {
  if (!id.startsWith('pr-')) return (lessonById(id) as Lesson | undefined) ?? null;
  const built = buildLesson(id.slice(3), stats, { count: 12, nowMs: Date.now() }, Date.now() % 100000) as { steps?: Step[] } | null;
  const steps = (built?.steps ?? []).filter((step) => step?.type);
  return steps.length ? { id, unit: null, practice: true, steps: [{ type: 'prIntro', count: steps.length }, ...steps] } : null;
}

export function LessonScreen({ lessonId }: { lessonId: string }): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const state = useProgress();
  const [lesson, setLesson] = React.useState<Lesson | null>();
  const [round, setRound] = React.useState(0);
  const ready = state !== null;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/tools/malay' as never));
  React.useEffect(() => {
    if (!state) return;
    if (state.hearts <= 0 || round === 0) updateProgress((s) => (s.hearts <= 0 ? { ...s, hearts: 5 } : s));
    const next = loadLesson(lessonId, state.stats);
    setLesson(next && (next.practice || isUnlocked(next.id, state.done)) ? next : null);
    // 题目只在进课（或重来）时出一次：⛔ 不随作答记录重出
  }, [ready, lessonId, round]);

  if (!state || lesson === undefined) return <Screen testID="screen-malay-lesson" bottomMode="own"><LoadingState testID="malay-lesson-loading" /></Screen>;
  if (lesson === null) {
    return <Screen testID="screen-malay-lesson" titleKey="malay.title" bottomMode="own">
      <EmptyState kind="noResult" title={t('malay.unavailable')} actionLabel={t('action.back')} onAction={leave} />
    </Screen>;
  }
  return <Runner key={`${lesson.id}-${round}`} lesson={lesson} hearts={state.hearts} onLeave={leave} onRetry={() => setRound((n) => n + 1)} />;
}

function Runner({ lesson, hearts, onLeave, onRetry }: { lesson: Lesson; hearts: number; onLeave: () => void; onRetry: () => void }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [index, setIndex] = React.useState(0);
  const [wrong, setWrong] = React.useState(0);
  const [result, setResult] = React.useState<'pass' | 'fail' | null>(null);
  const [verdict, setVerdict] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [picked, setPicked] = React.useState<number | null>(null);
  const [arranged, setArranged] = React.useState<number[]>([]);
  const [left, setLeft] = React.useState<string | null>(null);
  const [matched, setMatched] = React.useState<string[]>([]);
  const xp = React.useRef(0);
  const step = lesson.steps[index];
  const isEn = locale === 'en';

  React.useEffect(() => { if (step.type === 'listen' && step.sMs) speak(step.sMs); }, [step]);

  const miss = (ms: string | null, chosen: string | null, kind: string) => {
    answered(ms, false, chosen, kind);
    setWrong((n) => n + 1);
  };
  const advance = () => {
    if (hearts <= 0) { setResult('fail'); return; }
    if (index + 1 >= lesson.steps.length) {
      xp.current = settle(lesson.id, lesson.practice === true, wrong);
      setResult('pass');
      return;
    }
    setIndex(index + 1);
    setVerdict(null); setPicked(null); setArranged([]); setLeft(null); setMatched([]);
  };

  const meaning = (ms: string) => vTextOf(unitOfMs(ms) ?? step.unit ?? lesson.unit, ms, isEn) as string;
  const sentence = (ms: string) => { const unit = unitOfMs(ms) ?? lesson.unit; return unit ? sText(unit, ms, isEn) as string : ms; };
  const question = step.type === 'mcq' && step.kind === 'gq' && lesson.unit ? (gqOf(lesson.unit, isEn) as { q: string; opts: string[]; a: number; why?: string }[])[step.gqIdx ?? 0] : null;
  const options = question ? question.opts : step.type === 'listen' ? (step.optMs ?? []).map(sentence) : step.opts ?? [];
  const correct = question ? question.a : step.a ?? -1;

  const choose = (at: number) => {
    if (verdict) return;
    setPicked(at);
    const ok = at === correct;
    const word = step.type === 'listen' ? step.sMs ?? null : step.kind === 'vocab' ? step.ms ?? null : null;
    const chosenWord = step.type === 'listen' ? step.optMs?.[at] ?? null : step.opts?.[at] ?? null;
    if (ok) answered(word, true, null, step.type === 'listen' ? 'listen' : 'vocab');
    else miss(word, chosenWord, step.type === 'listen' ? 'listen' : 'vocab');
    const note = step.type === 'listen' ? step.sMs : question?.why;
    setVerdict({ ok, text: ok ? note ?? t('malay.right') : `${t('malay.wrong', { a: options[correct] })}` });
    if (step.kind === 'vocab' && step.ms) speak(step.ms);
  };

  const check = () => {
    const built = arranged.map((i) => step.tokens![i]).join(' ');
    const ok = built === step.answer;
    if (ok) answered(step.sMs ?? null, true, null, 'arrange');
    else miss(step.sMs ?? null, null, 'arrange');
    setVerdict({ ok, text: ok ? t('malay.right') : t('malay.wrong', { a: step.answer ?? '' }) });
    speak(step.answer ?? '');
  };

  const columns = React.useMemo(() => {
    if (step.type !== 'match') return null;
    const random = seeded((step.msList?.length ?? 0) + index);
    return { left: shuffle(step.msList, random) as string[], right: shuffle(step.msList, random) as string[] };
  }, [step, index]);
  const pair = (ms: string) => {
    if (left === null) return;
    if (ms === left) {
      answered(ms, true, null, 'match');
      const done = [...matched, ms];
      setMatched(done);
      if (done.length === step.msList?.length) setVerdict({ ok: true, text: t('malay.right') });
    } else {
      miss(left, ms, 'match');
    }
    setLeft(null);
  };

  if (result) {
    const nextLesson = result === 'pass' && !lesson.practice ? nextLessonAfter(lesson.id) as { id: string } | null : null;
    return (
      <Screen testID="screen-malay-lesson" bottomMode="own">
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: theme.space('space_4'), padding: theme.space('space_6') }}>
          <Text testID="malay-result" role="title" emphasis="strong">{t(result === 'pass' ? 'malay.passed' : 'malay.failed')}</Text>
          {result === 'pass' ? <Text role="body" colorToken="text-secondary">{t('malay.score', { xp: xp.current, wrong })}</Text> : null}
          {result === 'fail' ? <Button testID="malay-again" fullWidth label={t('malay.again')} onPress={onRetry} /> : null}
          {nextLesson ? <Button testID="malay-next-lesson" fullWidth label={t('malay.nextLesson')} onPress={() => router.replace(`/tools/malay/lesson?id=${nextLesson.id}` as never)} /> : null}
          <Button testID="malay-leave" fullWidth variant="secondary" label={t('malay.backToList')} onPress={onLeave} />
        </View>
      </Screen>
    );
  }

  const isChoice = step.type === 'mcq' || step.type === 'listen';
  const info = step.type === 'intro' || step.type === 'prIntro' || step.type === 'grammar' || step.type === 'speak';
  const button = verdict || info
    ? { label: t(step.type === 'speak' && !verdict ? 'malay.readDone' : 'malay.next'), onPress: advance, disabled: false }
    : step.type === 'arrange' ? { label: t('malay.check'), onPress: check, disabled: arranged.length === 0 } : null;
  const card = (selected: boolean, good: boolean | null) => ({
    padding: theme.space('space_4'), borderRadius: theme.radius('radius_medium'), borderWidth: theme.borderWidth('border_width_brutal'),
    borderColor: theme.color[good === true ? 'state-success' : good === false ? 'state-danger' : selected ? 'text-brand' : 'border-input'].value,
    backgroundColor: theme.color['bg-surface'].value,
  });
  const sound = (text: string, id: string) => <Button testID={id} variant="secondary" label={t('malay.listen')} onPress={() => speak(text)} />;
  const grammar = step.type === 'grammar' && step.unit ? grammarOf(step.unit, isEn) as { title: string; lead: string; points?: string[]; examples?: { ms: string; text: string }[] } : null;

  return (
    <Screen testID="screen-malay-lesson" bottomMode="own"
      header={<View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3'), paddingHorizontal: theme.space('space_3') }}>
        <IconButton testID="malay-quit" Icon={X} accessibilityLabel={t('action.close')} onPress={onLeave} />
        <View style={{ flex: 1 }}><ProgressBar value={index / lesson.steps.length} thickness="space_2" /></View>
        <Text testID="malay-hearts" role="label">{t('malay.hearts', { n: hearts })}</Text>
      </View>}
      footer={<View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2'), gap: theme.space('space_2') }}>
        {verdict ? <Text testID="malay-verdict" role="body" emphasis="strong" colorToken={verdict.ok ? 'text-success' : 'text-danger'}>{verdict.text}</Text> : null}
        {button ? <Button testID="malay-primary" fullWidth label={button.label} disabled={button.disabled} onPress={button.onPress} /> : null}
      </View>}>
      <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
        {step.type === 'intro' && step.unit ? <>
          <Text role="title" emphasis="strong">{step.unit.title}</Text>
          <Text role="body" colorToken="text-secondary">{`${uLabel(step.unit, isEn) as string} · ${uDesc(step.unit, isEn) as string}`}</Text>
          <Text role="body">{t('malay.intro', { words: step.unit.vocab.length, sentences: step.unit.sentences.length })}</Text>
        </> : null}
        {step.type === 'prIntro' ? <Text role="title" emphasis="strong">{t('malay.practiceIntro', { n: step.count ?? 0 })}</Text> : null}
        {grammar ? <>
          <Text role="title" emphasis="strong">{grammar.title}</Text>
          <Text role="body" colorToken="text-secondary">{grammar.lead}</Text>
          {(grammar.points ?? []).map((point) => <Text key={point} role="body">{point}</Text>)}
          {(grammar.examples ?? []).map((example) => <Surface key={example.ms} rounded="radius_medium" padding="space_3">
            <Text role="body" emphasis="strong">{example.ms}</Text>
            <Text role="caption" colorToken="text-secondary">{example.text}</Text>
          </Surface>)}
        </> : null}
        {step.type === 'mcq' ? <Text testID="malay-question" role="title" emphasis="strong">{question ? question.q : t('malay.howToSay', { a: meaning(step.ms ?? '') })}</Text> : null}
        {step.type === 'listen' ? <>
          <Text role="title" emphasis="strong">{t('malay.qListen')}</Text>
          {sound(step.sMs ?? '', 'malay-play')}
        </> : null}
        {isChoice ? options.map((option, at) => (
          <Pressable key={`${option}-${at}`} testID={`malay-option-${at}`} disabled={verdict !== null} accessibilityRole="button" accessibilityLabel={option}
            accessibilityState={{ selected: picked === at }} contentAlign="stretch" onPress={() => choose(at)}
            style={card(picked === at, verdict ? (at === correct ? true : picked === at ? false : null) : null)}>
            <Text role="body">{option}</Text>
          </Pressable>
        )) : null}
        {columns ? <>
          <Text role="title" emphasis="strong">{t('malay.qMatch')}</Text>
          <View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
            {(['left', 'right'] as const).map((side) => (
              <View key={side} style={{ flex: 1, gap: theme.space('space_2') }}>
                {columns[side].map((ms) => (
                  <Pressable key={ms} testID={`malay-${side}-${ms}`} disabled={matched.includes(ms)} accessibilityRole="button" accessibilityLabel={side === 'left' ? ms : meaning(ms)}
                    accessibilityState={{ selected: side === 'left' && left === ms, disabled: matched.includes(ms) }} contentAlign="stretch"
                    onPress={() => { if (side === 'left') { setLeft(ms); speak(ms); } else pair(ms); }}
                    style={[card(side === 'left' && left === ms, matched.includes(ms) ? true : null), matched.includes(ms) ? { opacity: 0.5 } : null]}>
                    <Text role="body">{side === 'left' ? ms : meaning(ms)}</Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        </> : null}
        {step.type === 'arrange' ? <>
          <Text role="title" emphasis="strong">{t('malay.qArrange')}</Text>
          <Text testID="malay-meaning" role="body" colorToken="text-secondary">{sentence(step.sMs ?? '')}</Text>
          {[arranged, step.tokens!.map((_, i) => i).filter((i) => !arranged.includes(i))].map((list, row) => (
            <View key={row} testID={row === 0 ? 'malay-answer' : 'malay-bank'} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space('space_2'), minHeight: theme.touchTarget }}>
              {list.map((i) => <Button key={i} testID={`malay-token-${i}`} variant="secondary" size="small" disabled={verdict !== null} label={step.tokens![i]}
                onPress={() => setArranged((current) => (row === 0 ? current.filter((x) => x !== i) : [...current, i]))} />)}
            </View>
          ))}
        </> : null}
        {step.type === 'speak' ? <>
          <Text role="title" emphasis="strong">{t('malay.qSpeak')}</Text>
          <Text role="headline">{step.sMs}</Text>
          <Text role="body" colorToken="text-secondary">{sentence(step.sMs ?? '')}</Text>
          {sound(step.sMs ?? '', 'malay-model')}
        </> : null}
      </ScrollView>
    </Screen>
  );
}
