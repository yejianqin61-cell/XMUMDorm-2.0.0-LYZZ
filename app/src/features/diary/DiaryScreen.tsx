/**
 * 日记（issue 240，线框 2026-12-25）：上面月历，下面当天的正文，停笔一秒自动保存。
 *
 * ⚠️ 当天内容没读出来之前⛔ 不给编辑：否则自动保存会用空白盖掉原来写的。
 */
import * as React from 'react';
import { AppState, View } from 'react-native';
import { useRouter } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';

import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { LoadingState } from '@/components/ui/LoadingState';
import { Pressable } from '@/components/ui/Pressable';
import { Screen } from '@/components/ui/Screen';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { TextArea } from '@/components/ui/TextArea';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { formatWhen } from '@/shared/time';
import { getDiaryDay, getDiaryMonth, getDiaryOverview, saveDiaryDay } from '../../../../shared/api/diary';
import { localYmd, monthGrid, parseMonth, shiftMonth } from '../../../../shared/utils/studyCalendar';

export const DIARY_SAVE_DELAY_MS = 1000;
const MAX_LENGTH = 5000;
type Cell = { ymd: string; day: number; inMonth: boolean };
type Month = { year: number; monthIndex: number };

const contentOf = (value: unknown): string => {
  const content = (value as { content?: unknown } | null)?.content;
  return typeof content === 'string' ? content : '';
};

export function DiaryScreen(): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const session = useSession();
  return (
    <Screen testID="screen-diary" titleKey="diary.title" bottomMode="own" scroll={session.isSignedIn}>
      {session.isSignedIn
        // 换账号时整块重挂：⛔ 不能把上一个人的日记留在屏幕上
        ? <DiaryBody key={session.identifier} />
        : <EmptyState testID="diary-sign-in" kind="signin" title={t('diary.signIn')} actionLabel={t('auth.login')} onAction={() => router.push('/login')} />}
    </Screen>
  );
}

function DiaryBody(): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const today = React.useMemo(() => localYmd(new Date()) as string, []);
  const [date, setDate] = React.useState(today);
  const [month, setMonth] = React.useState(() => parseMonth(today) as Month);
  const [written, setWritten] = React.useState<ReadonlySet<string>>(new Set());
  const [day, setDay] = React.useState<{ date: string; text: string } | null>(null);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [save, setSave] = React.useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [lastYear, setLastYear] = React.useState<{ date: string; text: string } | null>(null);

  /** 还没存上的内容，按日期分开放：换一天写也不会盖掉前一天 */
  const unsaved = React.useRef(new Map<string, string>());
  const queue = React.useRef<Promise<void>>(Promise.resolve());
  const flush = React.useCallback(() => {
    queue.current = queue.current.then(async () => {
      for (const [on, content] of [...unsaved.current]) {
        setSave('saving');
        try {
          await saveDiaryDay({ date: on, content });
          // 保存期间又改过就留着，下一轮再存
          if (unsaved.current.get(on) === content) unsaved.current.delete(on);
          setWritten((current) => {
            const next = new Set(current);
            if (content.trim()) next.add(on);
            else next.delete(on);
            return next;
          });
          setSave('saved');
        } catch {
          setSave('failed');
        }
      }
    });
    return queue.current;
  }, []);

  const text = day?.date === date ? day.text : null;
  React.useEffect(() => {
    if (text === null || !unsaved.current.has(date)) return;
    const timer = setTimeout(() => void flush(), DIARY_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [date, text, flush]);
  // 离开页面或切到后台时马上存
  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') void flush(); });
    return () => { subscription.remove(); void flush(); };
  }, [flush]);

  React.useEffect(() => {
    let active = true;
    setLoadFailed(false);
    setLastYear(null);
    const draft = unsaved.current.get(date);
    if (draft !== undefined) setDay({ date, text: draft });
    else {
      setDay(null);
      void getDiaryDay(date).then(
        (data: unknown) => { if (active) setDay({ date, text: contentOf(data) }); },
        () => { if (active) setLoadFailed(true); });
    }
    void (async () => {
      const overview = (await getDiaryOverview(date)) as { sameDayPastYears?: { date?: unknown; hasDiary?: unknown }[] } | null;
      const past = overview?.sameDayPastYears?.find((item) => item.hasDiary && typeof item.date === 'string');
      if (!past) return;
      const content = contentOf(await getDiaryDay(past.date as string));
      if (active && content.trim()) setLastYear({ date: past.date as string, text: content });
    })().catch(() => { /* 往年今日取不到就不显示 */ });
    return () => { active = false; };
  }, [date, attempt]);

  React.useEffect(() => {
    let active = true;
    void getDiaryMonth(month.year, month.monthIndex + 1).then((rows: unknown) => {
      if (!active || !Array.isArray(rows)) return;
      setWritten((current) => new Set([...current, ...rows.map((row) => String((row as { date?: unknown }).date).slice(0, 10))]));
    }, () => {});
    return () => { active = false; };
  }, [month]);

  const select = (next: string) => {
    void flush();
    setSave('idle');
    setDate(next);
  };
  const move = (delta: number) => setMonth(shiftMonth(month.year, month.monthIndex, delta) as Month);
  const edit = (next: string) => {
    unsaved.current.set(date, next);
    setDay({ date, text: next });
    setSave('idle');
  };

  const pad = { marginHorizontal: theme.space('space_4') };
  return (
    <View style={{ gap: theme.space('space_3'), paddingVertical: theme.space('space_2') }}>
      <Surface rounded="radius_large" padding="space_3" style={{ ...pad, gap: theme.space('space_2') }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton testID="diary-prev" Icon={ChevronLeft} accessibilityLabel={t('calendar.prev')} onPress={() => move(-1)} />
          <Text testID="diary-month" role="headline" emphasis="strong">{`${month.year}-${String(month.monthIndex + 1).padStart(2, '0')}`}</Text>
          <IconButton testID="diary-next" Icon={ChevronRight} accessibilityLabel={t('calendar.next')} onPress={() => move(1)} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {(monthGrid(month.year, month.monthIndex) as Cell[]).map((cell) => {
            const chosen = cell.ymd === date;
            const has = written.has(cell.ymd);
            const future = cell.ymd > today;
            return (
              <Pressable key={cell.ymd} testID={`diary-day-${cell.ymd}`} disabled={future} onPress={() => select(cell.ymd)} accessibilityRole="button"
                accessibilityLabel={`${cell.ymd}${has ? ` ${t('diary.written')}` : ''}`} accessibilityState={{ selected: chosen, disabled: future }}
                style={{ width: '14.28%', minHeight: theme.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius('radius_full'),
                  backgroundColor: theme.color[chosen ? 'action-primary' : has ? 'bg-brand-soft' : 'bg-surface'].value }}>
                <Text role="body" emphasis={chosen ? 'strong' : undefined} colorToken={chosen ? 'text-on-fill' : cell.inMonth && !future ? 'text-primary' : 'text-muted'}>{String(cell.day)}</Text>
              </Pressable>
            );
          })}
        </View>
      </Surface>

      <Surface rounded="radius_large" padding="space_3" style={{ ...pad, gap: theme.space('space_2') }}>
        <Text testID="diary-date" role="headline" emphasis="strong">{formatWhen(date, locale, { dateOnly: true })}</Text>
        {loadFailed ? (
          <InlineNotice testID="diary-load-failed" tone="warning" message={t('diary.loadFailed')} actionLabel={t('action.retry')} onAction={() => setAttempt((n) => n + 1)} />
        ) : text === null ? (
          <LoadingState testID="diary-loading" variant="spinner" />
        ) : (
          <TextArea testID="diary-text" bare tall label={t('diary.title')} placeholder={t('diary.placeholder')} maxLength={MAX_LENGTH} value={text} onChangeText={edit} />
        )}
        {save === 'saved' || save === 'saving' ? <Text testID="diary-status" role="caption" colorToken="text-muted">{t(save === 'saved' ? 'diary.saved' : 'diary.saving')}</Text> : null}
        {save === 'failed' ? <Button testID="diary-retry" variant="link" label={t('diary.saveFailed')} onPress={() => void flush()} /> : null}
      </Surface>

      {lastYear ? (
        <Surface testID="diary-last-year" rounded="radius_large" padding="space_3" style={{ ...pad, gap: theme.space('space_1') }}>
          <Text role="label" emphasis="strong">{`${t('diary.pastToday')} · ${lastYear.date.slice(0, 4)}`}</Text>
          <Text role="body" colorToken="text-secondary">{lastYear.text}</Text>
        </Surface>
      ) : null}
    </View>
  );
}
