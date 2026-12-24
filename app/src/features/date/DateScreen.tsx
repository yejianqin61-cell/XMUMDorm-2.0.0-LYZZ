/**
 * 交友（线框 DT-01…03，issue 234）。规则由服务端保证：先挂名片才能看别人；
 * 互相打招呼后才看得到联系方式。
 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';

import { AlertDialog } from '@/components/ui/AlertDialog';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Input } from '@/components/ui/Input';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { TextArea } from '@/components/ui/TextArea';
import { UnderlineFilter } from '@/components/ui/UnderlineFilter';
import { useSession } from '@/features/auth/session';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { toToolsError } from '@/features/tools/requestError';
import { useTheme } from '@/design-system/theme';
import type { AppError } from '@/i18n/errors';
import { useI18n, type MessageKey } from '@/i18n';
import { blockDateUser, deleteMyDateProfile, getMyDateProfile, isNeedProfileError, listDateCards, listDateMatches, saveMyDateProfile, sayHiToDateCard, DATE_LOOKING_FOR } from '../../../../shared/api/date';
import { emptyCard, readCards, readMyCard, splitTags, TAG_LEN, TAG_MAX, type DateCard, type MyCard } from './model';

const LOOKING: Record<string, MessageKey> = { friends: 'date.friends', study: 'date.study', activity: 'date.activity', dating: 'date.dating' };
type Tab = 'discover' | 'matches' | 'me';

export function DateScreen(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  const [tab, setTab] = React.useState<Tab>('discover');
  return <Screen testID="screen-date" titleKey="date.title" bottomMode="own">
    {!session.isSignedIn
      ? <EmptyState testID="date-sign-in" kind="noResult" title={t('date.signIn')} actionLabel={t('auth.login')} onAction={() => router.push('/login')} />
      : <>
        <View style={{ paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_2') }}>
          <SegmentedControl testID="date-tab" value={tab} onChange={(next) => setTab(next as Tab)}
            options={[{ value: 'discover', label: t('date.discover') }, { value: 'matches', label: t('date.matches') }, { value: 'me', label: t('date.mine') }]} />
        </View>
        {tab === 'discover' ? <Discover onNeedCard={() => setTab('me')} /> : tab === 'matches' ? <Matches /> : <MyCardForm />}
      </>}
  </Screen>;
}

function CardView({ card, children }: { card: DateCard; children: React.ReactNode }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  return <Card testID={`date-card-${card.userId}`} variant="outlined">
    <View style={{ flexDirection: 'row', gap: theme.space('space_3'), alignItems: 'center' }}>
      <Avatar size="space_8" kind="user" uri={card.avatar ?? undefined} fallbackText={card.name} />
      <View style={{ flex: 1 }}>
        <Text role="body" emphasis="strong">{`${card.name} · Lv.${card.level}`}</Text>
        <Text role="caption" colorToken="text-muted">{LOOKING[card.lookingFor] ? t(LOOKING[card.lookingFor]) : ''}</Text>
      </View>
    </View>
    {card.tags.length > 0 ? <Text role="label" colorToken="text-secondary">{card.tags.join(' · ')}</Text> : null}
    <Text role="body">{card.intro}</Text>
    {children}
  </Card>;
}

function Discover({ onNeedCard }: { onNeedCard: () => void }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [filter, setFilter] = React.useState('all');
  const [cards, setCards] = React.useState<readonly DateCard[]>([]);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'needCard' | 'error'>('loading');
  const [error, setError] = React.useState<AppError | null>(null);
  const [notice, setNotice] = React.useState<MessageKey | null>(null);
  const [blocking, setBlocking] = React.useState<DateCard | null>(null);
  const busy = React.useRef(false);
  const generation = React.useRef(0);

  const load = React.useCallback(async (next: string | null) => {
    const issue = ++generation.current;
    if (!next) setState('loading');
    try {
      const data = readCards(await listDateCards({ lookingFor: filter === 'all' ? undefined : filter, cursor: next ?? undefined }));
      if (issue !== generation.current) return;
      if (!data) throw new Error('Invalid cards');
      setCards((current) => (next ? [...current, ...data.cards] : data.cards));
      setCursor(data.cursor);
      setState('ready');
    } catch (failure) {
      if (issue !== generation.current) return;
      if (isNeedProfileError(failure)) setState('needCard');
      else { setError(toToolsError(failure)); setState('error'); }
    }
  }, [filter]);
  React.useEffect(() => { void load(null); }, [load]);

  const act = async (task: () => Promise<unknown>, gone: number, done: (result: unknown) => MessageKey | null): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setNotice(null);
    try {
      const result = await task();
      setCards((current) => current.filter((card) => card.userId !== gone));
      setNotice(done(result));
    } catch (failure) {
      const code = (failure as { body?: { code?: string } }).body?.code;
      setNotice(code === 'TERMS_NOT_ACCEPTED' ? 'date.needTerms' : 'users.failed');
    } finally {
      busy.current = false;
    }
  };

  if (state === 'loading') return <LoadingState testID="date-loading" />;
  if (state === 'needCard') return <EmptyState testID="date-need-card" kind="noResult" title={t('date.needCard')} actionLabel={t('date.write')} onAction={onNeedCard} />;
  if (state === 'error') return <ErrorState testID="date-error" error={error ?? { kind: 'unknown' }} onAction={() => void load(null)} />;

  return <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    <UnderlineFilter testID="date-filter" selectedKey={filter} onSelect={setFilter}
      options={[{ key: 'all', labelKey: 'action.all' }, ...DATE_LOOKING_FOR.map((key) => ({ key, labelKey: LOOKING[key] }))]} />
    {notice ? <InlineNotice testID="date-notice" tone={notice === 'date.matched' || notice === 'date.said' ? 'info' : 'warning'} message={t(notice)} /> : null}
    {notice === 'date.needTerms' ? <Button testID="date-terms" variant="link" label={t('auth.terms')} onPress={() => router.push('/me/legal/terms')} /> : null}
    {cards.length === 0 ? <EmptyState testID="date-empty" kind="noResult" title={t('date.noCards')} actionLabel={t('action.refresh')} onAction={() => void load(null)} /> : null}
    {cards.map((card) => <CardView key={card.userId} card={card}>
      <Button testID={`date-hi-${card.userId}`} fullWidth label={t('date.sayHi')}
        onPress={() => void act(() => sayHiToDateCard(card.userId), card.userId, (result) => ((result as { matched?: boolean } | null)?.matched ? 'date.matched' : 'date.said'))} />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: theme.space('space_2') }}>
        <Button testID={`date-block-${card.userId}`} variant="link" size="small" label={t('me.block.action')} onPress={() => setBlocking(card)} />
        <Button testID={`date-profile-${card.userId}`} variant="link" size="small" label={t('users.title')} onPress={() => router.push(`/users/${card.userId}` as never)} />
      </View>
    </CardView>)}
    {cursor ? <Button testID="date-more" variant="secondary" label={t('date.more')} onPress={() => void load(cursor)} /> : null}
    <AlertDialog testID="date-block-confirm" visible={blocking !== null} variant="danger" title={t('me.block.confirm.title', { name: blocking?.name ?? '' })}
      body={t('me.block.confirm.body')} confirmLabel={t('me.block.action')} cancelLabel={t('action.cancel')} onCancel={() => setBlocking(null)}
      onConfirm={() => { const target = blocking; setBlocking(null); if (target) void act(() => blockDateUser(target.userId), target.userId, () => null); }} />
  </ScrollView>;
}

function Matches(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const list = useCanteenResource<{ cards: readonly DateCard[] }>(() => listDateMatches(), readCards, []);
  const [copied, setCopied] = React.useState<number | null>(null);
  if (!list.data) return list.loading ? <LoadingState testID="date-matches-loading" /> : <ErrorState testID="date-matches-error" error={list.error ?? { kind: 'unknown' }} onAction={list.reload} />;
  if (list.data.cards.length === 0) return <EmptyState testID="date-no-match" kind="noResult" title={t('date.noMatch')} actionLabel={t('action.refresh')} onAction={list.reload} />;
  return <ScrollView contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    {list.data.cards.map((card) => <CardView key={card.userId} card={card}>
      <Text testID={`date-contact-${card.userId}`} role="title">{card.contact}</Text>
      <Button testID={`date-copy-${card.userId}`} fullWidth label={t(copied === card.userId ? 'date.copied' : 'date.copy')}
        onPress={() => void Clipboard.setStringAsync(card.contact).then(() => setCopied(card.userId))} />
    </CardView>)}
  </ScrollView>;
}

function MyCardForm(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const [card, setCard] = React.useState<MyCard>(emptyCard);
  const [tagText, setTagText] = React.useState('');
  const [exists, setExists] = React.useState(false);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [notice, setNotice] = React.useState<MessageKey | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);

  const load = React.useCallback(async () => {
    setState('loading');
    try {
      const mine = readMyCard(await getMyDateProfile());
      if (mine) { setCard(mine); setTagText(mine.tags.join(' ')); setExists(true); }
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  if (state === 'loading') return <LoadingState testID="date-mine-loading" />;
  if (state === 'error') return <ErrorState testID="date-mine-error" error={{ kind: 'unknown' }} onAction={() => void load()} />;

  const tags = splitTags(tagText);
  const tagError = tags.length > TAG_MAX ? t('date.tooManyTags') : tags.some((tag) => tag.length > TAG_LEN) ? t('date.tagTooLong') : undefined;
  const ready = card.intro.trim() && card.contact.trim() && !tagError;

  const save = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      await saveMyDateProfile({ content: card.intro, contact: card.contact, looking_for: card.lookingFor, tags, visible: card.visible });
      setExists(true);
      setNotice('date.saved');
    } catch (failure) {
      const code = (failure as { body?: { code?: string } }).body?.code;
      setNotice(code === 'TERMS_NOT_ACCEPTED' ? 'date.needTerms' : 'users.failed');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (): Promise<void> => {
    try {
      await deleteMyDateProfile();
      setCard(emptyCard); setTagText(''); setExists(false); setNotice('date.deleted');
    } catch {
      setNotice('users.failed');
    }
  };

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
    {notice ? <InlineNotice testID="date-mine-notice" tone={notice === 'date.saved' || notice === 'date.deleted' ? 'info' : 'warning'} message={t(notice)} /> : null}
    {notice === 'date.needTerms' ? <Button testID="date-terms" variant="link" label={t('auth.terms')} onPress={() => router.push('/me/legal/terms')} /> : null}
    <Checkbox testID="date-looking" label={t('date.looking')} groupLabel={t('date.looking')}
      options={DATE_LOOKING_FOR.map((key) => ({ value: key, label: t(LOOKING[key]), state: card.lookingFor === key ? 'checked' : 'unchecked' }))}
      onToggleOption={(value) => setCard((current) => ({ ...current, lookingFor: value }))} />
    <Input testID="date-tags" label={t('date.tags')} value={tagText} onChangeText={setTagText} errorText={tagError} />
    <TextArea testID="date-intro" label={t('date.intro')} value={card.intro} maxLength={300} counter required onChangeText={(intro) => setCard((current) => ({ ...current, intro }))} />
    <Input testID="date-contact-input" label={t('date.contact')} value={card.contact} maxLength={100} required onChangeText={(contact) => setCard((current) => ({ ...current, contact }))} />
    <Switch testID="date-visible" label={t('date.visible')} value={card.visible} onValueChange={(visible) => setCard((current) => ({ ...current, visible }))} />
    <Button testID="date-save" fullWidth loading={saving} disabled={!ready} label={t('date.save')} onPress={() => void save()} />
    {exists ? <Button testID="date-delete" variant="link" label={t('date.delete')} onPress={() => setConfirm(true)} /> : null}
    <AlertDialog testID="date-delete-confirm" visible={confirm} variant="danger" title={t('date.delete')} body={t('date.deleteBody')}
      confirmLabel={t('date.delete')} cancelLabel={t('action.cancel')} onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void remove(); }} />
  </ScrollView>;
}
