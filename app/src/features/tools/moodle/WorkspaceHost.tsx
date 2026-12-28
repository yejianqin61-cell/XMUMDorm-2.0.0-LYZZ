import * as React from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { SchoolSystemWebView, type SchoolSystemWebViewHandle } from '../SchoolSystemWebView';
import { SCHOOL_SYSTEMS } from '../schoolSystems';
import { MoodleWorkspaceScreen, type MoodleDeadlineGroup, type MoodleDueItem,
  type MoodleWorkspaceLabels } from './WorkspaceScreen';
import { LoadingState } from '@/components/ui/LoadingState';
import { EmptyState } from '@/components/ui/EmptyState';
import { MoodleDetailHeader, MoodleDetailScreen, type MoodleDetailLabels } from './DetailScreen';
import { createMoodleSync, type MoodleSyncSnapshot } from './sync';
import { clearMoodleCache, confirmedMoodleSchoolIdentity, persistMoodleSnapshot,
  restoreMoodleSnapshot, subscribeMoodleInvalidation, moodleCacheGeneration, peekMoodleSnapshot,
  type MoodleStoredSnapshot } from './cache';
import { cachedMoodleDetail, loadMoodleDetails, rememberMoodleDetail } from './detailCache';
import type { MoodleIdentityResult } from './identity';
import type { MoodleBridgeResult, MoodleReadRequest } from './bridge';
import type { MoodleModule } from './contract';
import { MOODLE_DETAIL_KINDS, safeMoodleReadUrl, type MoodleDetail, type MoodleDetailFailure, type MoodleDetailRequest,
  type MoodleDetailResult } from './detail';
import { isMoodleMaintenanceWindow } from './maintenance';
import { partitionMoodleDeadlines, planMoodleDeadlineReminders,
  type MoodleDeadlinePolicy, type MoodleReminderDelivery, type MoodleReminderPlan } from './deadlines';

export type MoodleReminderStatus = 'unavailable' | 'planned' | 'partial' | 'denied' | 'stale'
  | 'cleared' | 'failed';
export type MoodleWorkspaceHostLabels = MoodleWorkspaceLabels & MoodleDetailLabels & {
  firstLogin: string; backToNative: string; otherEvents: string;
  eventType: (value: string | null) => string; actionableStatus: (value: boolean | null) => string;
  deadlineBucket: (value: 'valid' | 'past' | 'unset' | 'future-anomaly') => string;
  detailStatus: (value: 'loading' | MoodleDetailFailure) => string;
  reminderStatus: (value: MoodleReminderStatus) => string;
};
export type MoodleWorkspaceHostProps = {
  /** Role A supplies every app-authored label from the single application t function. */
  labels: MoodleWorkspaceHostLabels;
  onOpenOriginal: (url: string) => void;
  /** 公告正文里的站外链接（只会是 https） */
  onOpenLink?: (url: string) => void;
  /** T-04 session probe forwarded from the embedded school page (password field present or not). */
  onSessionProbe?: (probe: { hasPasswordField: boolean }) => void;
  onReminderPlan?: (plan: MoodleReminderPlan) =>
    void | MoodleReminderDelivery | Promise<void | MoodleReminderDelivery>;
  onClearReminders?: () => void | Promise<void>;
  deadlinePolicy?: MoodleDeadlinePolicy;
  now?: () => number;
};
/** 上次同步超过这么久，连上学校后自动更新一次 */
const AUTO_REFRESH_AFTER = 30 * 60_000;
type DetailTarget = { courseId: number; module: MoodleModule; discussionUrl?: string };
type DetailView = { module: MoodleModule; courseId: number; request: MoodleDetailRequest | null;
  status: 'loading' | 'success' | MoodleDetailFailure; data: MoodleDetail | null };

/** P7 workspace with P2 course lists and P3 detail. The route provides the only Screen. */
export function MoodleWorkspaceHost(props: MoodleWorkspaceHostProps): React.ReactElement {
  const { labels, deadlinePolicy } = props;
  const latest = React.useRef(props);
  React.useLayoutEffect(() => { latest.current = props; }, [props]);
  const bridge = React.useRef<SchoolSystemWebViewHandle>(null);
  const theme = useTheme();
  const { t } = useI18n();
  const read = React.useCallback((request: MoodleReadRequest) => bridge.current?.readMoodle(request) ?? null, []);
  const [controller] = React.useState(() => createMoodleSync({ read: () => null }));
  const [snapshot, setSnapshot] = React.useState(() => controller.snapshot());
  const [mode, setMode] = React.useState<'web' | 'native'>('web');
  const [courseId, setCourseId] = React.useState<number | null>(null);
  const [trusted, setTrusted] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [sessionFailure, setSessionFailure] = React.useState<'expired' | 'wrong-origin' | null>(null);
  const [detail, setDetail] = React.useState<DetailView | null>(null);
  const [reminderStatus, setReminderStatus] = React.useState<MoodleReminderStatus>('unavailable');
  const pendingDetail = React.useRef<{ id: string; generation: number; view: DetailView; next?: DetailTarget } | null>(null);
  /** 还没连上学校时点开的内容：连上后补读 */
  const queuedDetail = React.useRef<DetailTarget | null>(null);
  /** 磁盘里上次的内容；连上学校之前先显示它 */
  const [stored, setStored] = React.useState<MoodleStoredSnapshot | null>(null);
  const storedRef = React.useRef(stored); storedRef.current = stored;
  /** 后台更新：沿用原来选的课，期间继续显示旧内容 */
  const [updating, setUpdating] = React.useState<number[] | null>(null);
  const schoolUser = React.useRef<number | null>(null);
  const proofSequence = React.useRef(0);
  const mounted = React.useRef(false);
  const reminderQueue = React.useRef(Promise.resolve());
  const reminderSequence = React.useRef(0);

  const deliverReminders = React.useCallback((plan: MoodleReminderPlan | null) => {
    const sequence = ++reminderSequence.current;
    const onPlan = latest.current.onReminderPlan;
    const action = plan === null ? latest.current.onClearReminders : onPlan && (() => onPlan(plan));
    if (!action) { setReminderStatus('unavailable'); return; }
    reminderQueue.current = reminderQueue.current.catch(() => undefined).then(async () => {
      try {
        const delivery = await action();
        if (mounted.current && sequence === reminderSequence.current) {
          const next: MoodleReminderStatus = plan === null ? 'cleared'
            : delivery === 'planned' || delivery === 'partial' || delivery === 'denied'
              || delivery === 'stale' ? delivery : 'planned';
          setReminderStatus(next);
        }
      } catch {
        if (mounted.current && sequence === reminderSequence.current) setReminderStatus('failed');
      }
    });
  }, []);

  React.useEffect(() => {
    mounted.current = true; controller.connectRead(read);
    const unsubscribeSync = controller.subscribe(() => setSnapshot(controller.snapshot()));
    const showStored = () => {
      void peekMoodleSnapshot().then(async (value) => {
        if (!mounted.current || value === null) return;
        await loadMoodleDetails(value.userId);
        if (!mounted.current) return;
        setStored(value);
        // 第一次拿到旧内容就直接进工作台；用户自己去了登录页时不拉回来
        if (storedRef.current === null) setMode('native');
      });
    };
    showStored();
    const unsubscribeCache = subscribeMoodleInvalidation((kind) => {
      schoolUser.current = null; proofSequence.current += 1; pendingDetail.current = null;
      controller.cancel(false); setTrusted(false); setUpdating(null);
      if (kind === 'suspended') { if (storedRef.current === null) setMode('web'); return; }
      queuedDetail.current = null; setStored(null); setDetail(null); setCourseId(null); setMode('web');
      setSessionFailure(null);
      deliverReminders(null);
    });
    return () => {
      mounted.current = false; proofSequence.current += 1; pendingDetail.current = null;
      unsubscribeSync(); unsubscribeCache(); controller.cancel(false);
    };
  }, [controller, deliverReminders, read]);

  const onIdentity = React.useCallback(async (result: MoodleIdentityResult) => {
    if (result.status === 'expired' || result.status === 'wrong-origin') setSessionFailure(result.status);
    if (result.status !== 'confirmed' || schoolUser.current === result.userId) return;
    schoolUser.current = result.userId;
    const sequence = ++proofSequence.current;
    const restored = await restoreMoodleSnapshot();
    if (!mounted.current || sequence !== proofSequence.current || confirmedMoodleSchoolIdentity() !== result.userId) return;
    await loadMoodleDetails(result.userId);
    if (!mounted.current || sequence !== proofSequence.current) return;
    if (restored) controller.adoptCache(); else controller.cancel(false);
    const previous = storedRef.current;
    if (restored && previous?.userId === result.userId && previous.selectedIds.length > 0
      && (latest.current.now ?? Date.now)() - previous.savedAt > AUTO_REFRESH_AFTER) {
      setUpdating(previous.selectedIds); controller.start();
    }
    setSessionFailure(null); setLoadFailed(false);
    setTrusted(true); setMode('native');
  }, [controller]);
  const onResponse = React.useCallback((result: MoodleBridgeResult, generation: number) => {
    if (result.status === 'expired' || result.status === 'wrong-origin') setSessionFailure(result.status);
    controller.receive(result, generation);
  }, [controller]);
  const onDetail = React.useCallback((result: MoodleDetailResult, generation: number) => {
    if (result.status === 'expired' || result.status === 'wrong-origin') setSessionFailure(result.status);
    const item = pendingDetail.current;
    if (!item || item.id !== result.requestId || item.generation !== generation || generation !== moodleCacheGeneration()) return;
    pendingDetail.current = null;
    if (result.status === 'success' && schoolUser.current !== null) rememberMoodleDetail(schoolUser.current, result.data);
    if (item.next && result.status === 'success') { readRef.current(item.next); return; }
    // 更新失败就继续显示上次的内容
    if (result.status !== 'success' && item.view.data) return;
    setDetail({ ...item.view, status: result.status, data: result.status === 'success' ? result.data : null });
  }, []);
  const openOriginal = React.useCallback((url: string) => {
    if (schoolUser.current === null || schoolUser.current !== confirmedMoodleSchoolIdentity()) return;
    const safe = safeMoodleReadUrl(url) ?? safeMoodleReadUrl(url, true);
    if (safe) latest.current.onOpenOriginal(safe);
  }, []);
  const readRef = React.useRef<(target: DetailTarget) => void>(() => undefined);
  const readDetail = React.useCallback((courseId: number, module: MoodleModule, discussionUrl?: string) => {
    const target: DetailTarget = { courseId, module, ...(discussionUrl ? { discussionUrl } : null) };
    const kind = discussionUrl ? 'discussion' : module.type;
    const url = discussionUrl ?? module.url;
    const request: MoodleDetailRequest | null = url && (MOODLE_DETAIL_KINDS as readonly string[]).includes(kind)
      ? { courseId, moduleId: module.id, kind: kind as MoodleDetailRequest['kind'], url } : null;
    const cached = url ? cachedMoodleDetail(url) : null;
    const view: DetailView = { courseId, module, request, status: cached ? 'success' : 'unavailable', data: cached };
    queuedDetail.current = null; pendingDetail.current = null;
    if (!request) {
      // 测验、外部链接这类没有 App 内版式：直接去学校原页，不先弹一个「暂时不可用」
      const safe = url ? safeMoodleReadUrl(url) : null;
      if (safe) latest.current.onOpenOriginal(safe); else setDetail(view);
      return;
    }
    const send = (item: MoodleDetailRequest, next?: DetailTarget): boolean => {
      const id = bridge.current?.readMoodleDetail?.(item);
      if (!id) return false;
      pendingDetail.current = { id, generation: moodleCacheGeneration(), view, ...(next ? { next } : null) };
      return true;
    };
    // 帖子地址要先在本次会话的公告列表里见过才能读：没见过就先读一遍列表
    const sent = send(request) || (kind === 'discussion' && !!module.url
      && send({ courseId, moduleId: module.id, kind: 'forum', url: module.url }, target));
    if (!sent && !readyRef.current) queuedDetail.current = target;
    if (!cached && (sent || queuedDetail.current)) view.status = 'loading';
    setDetail(view);
  }, []);
  React.useLayoutEffect(() => { readRef.current = (target) => readDetail(target.courseId, target.module, target.discussionUrl); });
  const ready = trusted && snapshot.phase === 'ready';
  const readyRef = React.useRef(ready); readyRef.current = ready;
  React.useEffect(() => {
    const target = queuedDetail.current;
    if (ready && target) readRef.current(target);
  }, [ready]);
  React.useEffect(() => {
    if (!sessionFailure || !queuedDetail.current) return;
    queuedDetail.current = null;
    setDetail((current) => (current?.status === 'loading' ? { ...current, status: sessionFailure } : current));
  }, [sessionFailure]);
  React.useEffect(() => {
    if (updating === null) return;
    if (snapshot.phase === 'choosing') controller.choose(updating);
    else if (snapshot.phase === 'ready' && snapshot.data.states.length > 0) setUpdating(null);
    else if (snapshot.phase === 'error') setUpdating(null);
  }, [updating, snapshot, controller]);

  const now = (props.now ?? Date.now)();
  const maintenance = isMoodleMaintenanceWindow(now);
  /** 用户看到的那份：连上并同步好 → 最新；否则有旧的就先显示旧的 */
  const shown: MoodleSyncSnapshot = stored && (!trusted || updating !== null || (snapshot.phase === 'error' && snapshot.data.courses.length === 0))
    ? { phase: 'ready', failure: trusted ? snapshot.failure : null, candidates: [], selectedIds: stored.selectedIds,
      data: { generation: -1, courses: stored.courses, states: stored.states, events: stored.events } }
    : snapshot;
  const buckets = partitionMoodleDeadlines(shown.data.states, shown.data.events, now, deadlinePolicy);
  const plan = planMoodleDeadlineReminders(buckets, now, deadlinePolicy);
  const planSignature = JSON.stringify(plan);
  React.useEffect(() => {
    if (!trusted || snapshot.phase !== 'ready') return;
    void persistMoodleSnapshot().then(() => peekMoodleSnapshot()).then((value) => { if (mounted.current && value) setStored(value); });
    deliverReminders(JSON.parse(planSignature) as MoodleReminderPlan);
  }, [trusted, snapshot.phase, snapshot.data.generation, planSignature, deliverReminders]);

  const deadlineIds = new Set([...buckets.valid, ...buckets.past, ...buckets.futureAnomalies].map((row) => row.event.id));
  const otherEvents = shown.data.events.filter((event) => !deadlineIds.has(event.id));
  const deadlineRows = [
    { key: 'past' as const, rows: buckets.past },
    { key: 'future-anomaly' as const, rows: buckets.futureAnomalies },
  ];
  const clearButton = <Button testID="moodle-clear" label={labels.clear} variant="ghost" onPress={clearMoodleCache} />;
  const due: MoodleDueItem[] = buckets.valid.map((row) => ({ key: String(row.event.id), courseId: row.courseId, module: row.module, dueAt: row.dueAt }));
  /** 首页只突出「待交」，其余（已过期、无截止、其他事件）收在折叠里 */
  const groups: MoodleDeadlineGroup[] = [
    ...deadlineRows.map(({ key, rows }) => ({ key, title: labels.deadlineBucket(key),
      items: rows.map((row) => ({ key: `deadline-${row.event.id}`, title: row.module.name, meta: labels.formatTime(row.dueAt) })) })),
    { key: 'unset', title: labels.deadlineBucket('unset'),
      items: buckets.unset.map((row) => ({ key: `unset-${row.courseId}:${row.module.id}`, title: row.module.name, meta: null })) },
    { key: 'other', title: labels.otherEvents, items: otherEvents.map((event) => ({ key: `event-${event.id}`, title: event.name,
      meta: [labels.eventType(event.eventType ?? null), event.time > 0 && Number.isFinite(new Date(event.time * 1000).getTime())
        ? labels.formatTime(event.time * 1000) : null].filter(Boolean).join(' · ') })) },
  ].filter((group) => group.items.length > 0);
  /** 一层层退：帖子 → 公告列表 → 课程 → 首页 */
  const closeDetail = () => {
    pendingDetail.current = null; queuedDetail.current = null;
    if (detail?.request?.kind === 'discussion') readDetail(detail.courseId, detail.module); else setDetail(null);
  };
  const detailOriginalUrl = detail?.request?.url ?? detail?.module.url;
  return <View testID="moodle-host" style={{ flex: 1 }}>
    {mode === 'web' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space('space_2'),
      padding: theme.space('space_3') }}>
      <Text>{labels.firstLogin}</Text>
      {sessionFailure ? <Text testID="moodle-session-failure" colorToken="text-danger">{labels.failure(sessionFailure)}</Text> : null}
      {loadFailed ? <><Text colorToken="text-danger">{labels.failure('unavailable')}</Text>
        <Button testID="moodle-login-retry" label={t('action.retry')} onPress={() => bridge.current?.reload?.()} /></> : null}
      <Button testID="moodle-native" label={labels.backToNative} disabled={!trusted && !stored} variant="secondary"
        onPress={() => { if (trusted) controller.adoptCache(); setMode('native'); }} />
      {clearButton}
    </View> : null}
    <View testID="moodle-webview-area" style={mode === 'web' ? { flex: 1 } : { height: 0, overflow: 'hidden' }}
      accessibilityElementsHidden={mode !== 'web'} importantForAccessibility={mode === 'web' ? 'auto' : 'no-hide-descendants'}>
      <SchoolSystemWebView ref={bridge} system={SCHOOL_SYSTEMS.find((system) => system.id === 'moodle')!} preserveSnapshotOnClose
        onMoodleIdentity={onIdentity} onMoodleResponse={onResponse} onMoodleDetail={onDetail}
        onMoodleLoadFailureChange={setLoadFailed}
        onSessionProbe={(probe) => latest.current.onSessionProbe?.(probe)} />
    </View>
    {mode === 'native' ? <View style={{ flex: 1 }}>
      {/* 看详情时工作台只是藏起来：返回后还在原来的位置、原来的筛选 */}
      <View style={{ flex: 1, ...(detail ? { display: 'none' as const } : null) }}>
        <MoodleWorkspaceScreen labels={labels} snapshot={shown} now={now} courseId={courseId} onCourse={setCourseId} due={due} groups={groups}
          reminderNotice={['denied', 'partial', 'failed'].includes(reminderStatus) ? labels.reminderStatus(reminderStatus) : null}
          connection={trusted ? (updating ? 'updating' : 'online') : sessionFailure || loadFailed ? 'signed-out' : 'connecting'}
          savedAt={stored?.savedAt ?? null} maintenance={maintenance} onClear={clearMoodleCache}
          onLogin={() => { bridge.current?.cancelMoodleReads?.(); controller.cancel(false); setMode('web'); }}
          onSync={() => {
            if (!trusted) { setMode('web'); return; }
            pendingDetail.current = null; setDetail(null); setCourseId(null); setUpdating(null); controller.start();
          }}
          onCancel={() => { bridge.current?.cancelMoodleReads?.(); controller.cancel(); }}
          onChoose={(ids) => controller.choose(ids)} onModule={readDetail} />
      </View>
      {detail === null ? null : detail.status === 'success' && detail.data
        ? <MoodleDetailScreen detail={detail.data} labels={labels} title={detail.module.name} now={now}
          dueAt={due.find((item) => item.courseId === detail.courseId && item.module.id === detail.module.id)?.dueAt ?? null}
          onBack={closeDetail} onOriginal={openOriginal} onLink={(url) => latest.current.onOpenLink?.(url)}
          onDiscussion={(url) => readDetail(detail.courseId, detail.module, url)} />
        : <View testID="moodle-detail-state" style={{ flex: 1 }}>
          <MoodleDetailHeader title={detail.module.name} labels={labels} onBack={closeDetail}
            onOriginal={detailOriginalUrl ? () => openOriginal(detailOriginalUrl) : undefined} />
          {detail.status === 'loading' ? <LoadingState testID="moodle-detail-loading" />
            : <EmptyState testID="moodle-detail-failed" kind="broken" title={labels.detailStatus(detail.status === 'success' ? 'invalid-data' : detail.status)}
              actionLabel={detail.request ? t('action.retry') : undefined} onAction={() => readDetail(detail.courseId, detail.module,
                detail.request?.kind === 'discussion' ? detail.request.url : undefined)} />}
        </View>}
    </View> : null}
  </View>;
}
