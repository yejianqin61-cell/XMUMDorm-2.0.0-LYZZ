import * as mockReact from 'react';
import { View as MockView } from 'react-native';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import type { WebViewProps, WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import { renderApp } from './helpers/renderApp';
import { MoodleWorkspaceHost, type MoodleWorkspaceHostLabels } from '@/features/tools/moodle/WorkspaceHost';
import { clearMoodleCache, settleMoodleStorage, confirmMoodleSchoolIdentity, selectMoodleCourses,
  writeMoodleCache, moodleCacheGeneration, persistMoodleSnapshot, closeMoodleCache, readMoodleCache, peekMoodleSnapshot,
  subscribeMoodleInvalidation } from '@/features/tools/moodle/cache';
import { readTokenSync, saveToken, clearToken } from '@/features/auth/tokenStore';

const mockInject = jest.fn();
const mockReload = jest.fn();
let mockProps: WebViewProps;
jest.mock('react-native-webview', () => ({ __esModule: true,
  default: mockReact.forwardRef(function FakeWebView(props: WebViewProps, ref) {
    mockReact.useImperativeHandle(ref, () => ({ injectJavaScript: mockInject, reload: mockReload }));
    mockReact.useLayoutEffect(() => { mockProps = props; }); return <MockView />;
  }),
}));
const now = Date.parse('2026-10-11T00:00:00Z');
const moduleUrl = 'https://l.xmu.edu.my/mod/forum/view.php?id=101';
const discussionUrl = 'https://l.xmu.edu.my/mod/forum/discuss.php?d=71';
const labels: MoodleWorkspaceHostLabels = { firstLogin: 'First login', login: 'Login', sync: 'Sync', cancel: 'Cancel',
  confirmSelection: 'Choose', chooseCourses: 'Choose courses', empty: 'Empty', original: 'Original', unknownSection: 'Other section',
  maintenance: 'Moodle maintenance', offline: 'Offline', connection: (value) => `connection ${value}`,
  phase: (value) => `phase ${value}`, failure: (value) => `failure ${value}`, moduleType: (value) => `type ${value}`,
  back: 'Back', clear: 'Clear Moodle', backToNative: 'Native', otherEvents: 'Other events',
  eventType: (value) => 'event type ' + String(value), actionableStatus: (value) => 'actionable ' + String(value),
  deadlineBucket: (value) => `bucket ${value}`, formatTime: (value) => new Date(value).toISOString(),
  detailStatus: (value) => `detail ${value}`, reminderStatus: (value) => `reminders ${value}`,
  submissionStatus: (value) => `submission ${value}`, gradingStatus: (value) => `grading ${value}`,
  locked: 'Locked', fileUnknown: 'Unknown file details', fileMetadata: (file) => `${file.mimeType} ${file.size}` };

function requestId(prefix: string) {
  const script = [...mockInject.mock.calls].reverse().find((call) => String(call[0]).includes(`requestId:`)
    && String(call[0]).includes(`"${prefix}:`))?.[0] as string;
  return script.match(new RegExp(`requestId:\\s*"(${prefix}:\\d+)"`))![1];
}
async function message(data: unknown) {
  await act(() => mockProps.onMessage?.({ nativeEvent: { url: 'https://l.xmu.edu.my/my/',
    data: JSON.stringify(data) } } as WebViewMessageEvent));
}
async function confirm(userId = 123) {
  await act(() => mockProps.onNavigationStateChange?.({ url: 'https://l.xmu.edu.my/my/', loading: false } as WebViewNavigation));
  await message({ kind: 'dorm:moodle:identity', requestId: requestId('identity'), status: 'confirmed', userId });
}
async function core(method: string, data: unknown) {
  await message({ kind: 'dorm:moodle', requestId: requestId('moodle'), method, status: 'success', data });
}
/** 首页 → 课程页 → 那一项 */
async function openModule(view: Awaited<ReturnType<typeof renderApp>>) {
  if (view.queryByTestId('moodle-course-1')) await fireEvent.press(view.getByTestId('moodle-course-1'));
  await fireEvent.press(view.getByTestId('moodle-module-101'));
}
const course = { id: 1, name: 'Course one', visible: true };
const state = { courseId: 1, sections: [{ id: 11, number: 1, title: 'Week one', moduleIds: [101] }],
  modules: [{ id: 101, sectionId: 11, type: 'forum', name: 'Announcements', url: moduleUrl,
    visible: true, userVisible: true, accessVisible: true }] };

beforeEach(async () => { clearMoodleCache(); await settleMoodleStorage(); });

it('p3y3 workspace closes login sync details original and reminder callbacks', async () => {
  const onPlan = jest.fn(), onClear = jest.fn(), onOriginal = jest.fn();
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onReminderPlan={onPlan} onClearReminders={onClear} onOpenOriginal={onOriginal} />, { inScreen: true });
  expect(view.queryByTestId('moodle-workspace')).toBeNull();
  await confirm();
  expect(view.getByTestId('moodle-empty-courses')).toBeTruthy();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await core('courses', { courses: [course], nextOffset: 0 });
  await fireEvent.press(view.getByTestId('moodle-select-1'));
  await fireEvent.press(view.getByTestId('moodle-confirm-selection'));
  await core('state', state);
  await core('events', { events: [{ id: 5, courseId: 1, moduleId: 999, name: 'Deadline',
    time: now / 1000 + 86400, eventType: 'expectcompletionon', url: moduleUrl, action: { name: 'Open', itemCount: 1, actionable: true } }], firstId: 5, lastId: 5 });
  // 首页「待交」写的是哪项作业，不是日程的内部标题
  expect(within(view.getByTestId('moodle-section-due')).getByText('Announcements')).toBeTruthy();
  await core('events', { events: [], firstId: null, lastId: null });
  // 空尾页只是分页结束，已读到的截止还在
  expect(view.getByTestId('moodle-due-5')).toBeTruthy();
  expect(onPlan).toHaveBeenLastCalledWith([{ id: 'moodle:1:5', fireAt: now + 86400000 - 1800000, title: 'Announcements' }]);
  await openModule(view);
  const id = requestId('detail');
  const detail = { kind: 'forum', courseId: 1, moduleId: 101, url: moduleUrl, description: '',
    announcements: [{ id: 71, title: 'Full announcement', author: 'Dr One', pinned: true, url: discussionUrl }] };
  await message({ kind: 'dorm:moodle:detail', requestId: id, status: 'success', data: { ...detail, moduleId: 999 } });
  expect(view.getByTestId('moodle-detail-loading')).toBeTruthy();
  await message({ kind: 'dorm:moodle:detail', requestId: id, status: 'success', data: detail });
  await fireEvent.press(view.getByTestId('moodle-discussion-71'));
  expect(requestId('detail')).not.toBe(id);
  await message({ kind: 'dorm:moodle:detail', requestId: requestId('detail'), status: 'success', data: {
    kind: 'discussion', courseId: 1, moduleId: 101, url: discussionUrl, description: '', posts: [
      { id: 81, title: 'Post title', author: 'Dr One', createdAt: null, body: 'Post body',
        url: `${discussionUrl}#p81`, attachments: [] } ],
  } });
  expect(view.getByText('Post body')).toBeTruthy();
  await fireEvent.press(view.getByTestId('moodle-detail-original'));
  expect(onOriginal).toHaveBeenCalledWith(discussionUrl);
  // 一层层退：帖子 → 公告列表（用缓存，不重新等）→ 课程 → 首页
  await fireEvent.press(view.getByTestId('moodle-detail-back'));
  expect(view.getByTestId('moodle-discussion-71')).toBeTruthy();
  await fireEvent.press(view.getByTestId('moodle-detail-back'));
  expect(view.getByTestId('moodle-module-101')).toBeTruthy();
  await fireEvent.press(view.getByTestId('moodle-course-back'));
  await fireEvent.press(view.getByTestId('moodle-clear'));
  expect(readMoodleCache().courses).toEqual([]);
  expect(onClear).toHaveBeenCalled();
  await view.unmount(); await settleMoodleStorage();
});

it('shows the last synced courses at once and upgrades them after a fresh proof', async () => {
  confirmMoodleSchoolIdentity(123); selectMoodleCourses([1]);
  writeMoodleCache('courses', { courses: [course], nextOffset: 0 }, moodleCacheGeneration());
  writeMoodleCache('state', state, moodleCacheGeneration());
  await persistMoodleSnapshot(); closeMoodleCache(true); await settleMoodleStorage();
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} onOpenOriginal={jest.fn()}
    now={() => now} />, { inScreen: true });
  // 登录页还没确认账号：先看上次的内容，但它不进内存、也不能拿来请求
  await waitFor(() => expect(view.getByText('Course one')).toBeTruthy());
  expect(view.getByText('connection connecting')).toBeTruthy();
  expect(readMoodleCache().courses).toEqual([]);
  await confirm();
  expect(view.queryByText('connection connecting')).toBeNull();
  expect(view.getByText('Course one')).toBeTruthy();
  await view.unmount(); await settleMoodleStorage();
});

it('p3y3 forwards session probes from the embedded Moodle page', async () => {
  const onProbe = jest.fn();
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onSessionProbe={onProbe} onOpenOriginal={jest.fn()} />, { inScreen: true });
  await message({ kind: 'dorm:session', hasPasswordField: false });
  expect(onProbe).toHaveBeenCalledWith({ hasPasswordField: false });
  await view.unmount(); await settleMoodleStorage();
});

it('p3y3 shows the maintenance window instead of a generic failure', async () => {
  const maintenanceNow = Date.parse('2026-10-18T19:30:00Z'); // Kuala Lumpur 03:30
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => maintenanceNow}
    onOpenOriginal={jest.fn()} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await message({ kind: 'dorm:moodle', requestId: requestId('moodle'), method: 'courses', status: 'denied' });
  expect(view.getByText('Moodle maintenance')).toBeTruthy();
  expect(view.queryByText('failure denied')).toBeNull();
  await view.unmount(); await settleMoodleStorage();
});

it('p3y3 keeps the plain failure text outside the maintenance window', async () => {
  const daytime = Date.parse('2026-10-19T04:00:00Z'); // Kuala Lumpur 12:00
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => daytime}
    onOpenOriginal={jest.fn()} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await message({ kind: 'dorm:moodle', requestId: requestId('moodle'), method: 'courses', status: 'denied' });
  expect(view.getByText('failure denied')).toBeTruthy();
  expect(view.queryByText('Moodle maintenance')).toBeNull();
  await view.unmount(); await settleMoodleStorage();
});

it('p3y3 reports a denied reminder delivery instead of planned', async () => {
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onReminderPlan={async () => 'denied' as const} onOpenOriginal={jest.fn()} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await core('courses', { courses: [course], nextOffset: 0 });
  await fireEvent.press(view.getByTestId('moodle-select-1'));
  await fireEvent.press(view.getByTestId('moodle-confirm-selection'));
  await core('state', state);
  await core('events', { events: [{ id: 5, courseId: 1, moduleId: 101, name: 'Deadline', time: now / 1000 + 86400,
    eventType: 'expectcompletionon', url: moduleUrl, action: { name: 'Open', itemCount: 1, actionable: true } }], firstId: null, lastId: null });
  expect(view.getByText('reminders denied')).toBeTruthy();
  await view.unmount(); await settleMoodleStorage();
});

it('p3y3 invalidates a changed project token once when a cache listener reads immediately', async () => {
  const previous = readTokenSync();
  let calls = 0;
  moodleCacheGeneration();
  const unsubscribe = subscribeMoodleInvalidation(() => { calls += 1; readMoodleCache(); });
  try {
    await saveToken('new-project-token-y3');
    readMoodleCache();
    expect(calls).toBe(1);
  } finally { unsubscribe(); if (previous === null) await clearToken(); else await saveToken(previous); moodleCacheGeneration(); }
});

it('allows retrying a failed Moodle detail without leaving the selected resource', async () => {
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onOpenOriginal={jest.fn()} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await core('courses', { courses: [course], nextOffset: 0 });
  await fireEvent.press(view.getByTestId('moodle-select-1'));
  await fireEvent.press(view.getByTestId('moodle-confirm-selection'));
  await core('state', state);
  await core('events', { events: [], firstId: null, lastId: null });
  await openModule(view);
  const firstId = requestId('detail');
  await message({ kind: 'dorm:moodle:detail', requestId: firstId, status: 'timeout' });
  expect(view.getByText('detail timeout')).toBeTruthy();
  await fireEvent.press(view.getByText('重试'));
  expect(requestId('detail')).not.toBe(firstId);
  expect(view.getByTestId('moodle-detail-loading')).toBeTruthy();
  await view.unmount(); await settleMoodleStorage();
});

it('reports an unknown login page load failure and lets the user retry', async () => {
  mockReload.mockClear();
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onOpenOriginal={jest.fn()} />, { inScreen: true });
  await act(() => mockProps.onError?.({ nativeEvent: { code: -2, description: 'unknown',
    url: 'https://l.xmu.edu.my/' } } as never));
  expect(view.getByText('failure unavailable')).toBeTruthy();
  await fireEvent.press(view.getByTestId('moodle-login-retry'));
  expect(mockReload).toHaveBeenCalledTimes(1);
  await act(() => mockProps.onLoadStart?.({ nativeEvent: {} } as never));
  expect(view.queryByText('failure unavailable')).toBeNull();
  await view.unmount(); await settleMoodleStorage();
});

it('opens the selected discussion original after its detail fails and preserves the retry target', async () => {
  const onOriginal = jest.fn();
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onOpenOriginal={onOriginal} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await core('courses', { courses: [course], nextOffset: 0 });
  await fireEvent.press(view.getByTestId('moodle-select-1'));
  await fireEvent.press(view.getByTestId('moodle-confirm-selection'));
  await core('state', state);
  await core('events', { events: [], firstId: null, lastId: null });
  await openModule(view);
  await message({ kind: 'dorm:moodle:detail', requestId: requestId('detail'), status: 'success', data: {
    kind: 'forum', courseId: 1, moduleId: 101, url: moduleUrl, description: '',
    announcements: [{ id: 71, title: 'Selected discussion', author: 'Dr One', pinned: false, url: discussionUrl }],
  } });
  await fireEvent.press(view.getByTestId('moodle-discussion-71'));
  const failedId = requestId('detail');
  await message({ kind: 'dorm:moodle:detail', requestId: failedId, status: 'timeout' });
  await fireEvent.press(view.getByText('Original'));
  expect(onOriginal).toHaveBeenCalledWith(discussionUrl);
  await fireEvent.press(view.getByText('重试'));
  expect(requestId('detail')).not.toBe(failedId);
  expect(mockInject.mock.calls.at(-1)?.[0]).toContain(discussionUrl);
  await view.unmount(); await settleMoodleStorage();
});

it('keeps same-session data when visiting login and returning to the native workspace', async () => {
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onOpenOriginal={jest.fn()} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await core('courses', { courses: [course], nextOffset: 0 });
  await fireEvent.press(view.getByTestId('moodle-select-1'));
  await fireEvent.press(view.getByTestId('moodle-confirm-selection'));
  await core('state', state);
  await core('events', { events: [], firstId: null, lastId: null });
  await fireEvent.press(view.getByTestId('moodle-login'));
  expect(view.queryByTestId('moodle-workspace')).toBeNull();
  await fireEvent.press(view.getByTestId('moodle-native'));
  expect(view.getByText('Course one')).toBeTruthy();
  await fireEvent.press(view.getByTestId('moodle-course-1'));
  expect(view.getByTestId('moodle-module-101')).toBeTruthy();
  await view.unmount(); await settleMoodleStorage();
});

it('explains session expiry and hides private content until a new identity is confirmed', async () => {
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} now={() => now}
    onOpenOriginal={jest.fn()} />, { inScreen: true });
  await confirm();
  await fireEvent.press(view.getByTestId('moodle-sync'));
  await message({ kind: 'dorm:moodle', requestId: requestId('moodle'), method: 'courses', status: 'expired' });
  expect(view.queryByTestId('moodle-workspace')).toBeNull();
  expect(view.getByText('failure expired')).toBeTruthy();
  expect(readMoodleCache().courses).toEqual([]);
  await confirm(456);
  expect(view.queryByText('failure expired')).toBeNull();
  expect(view.getByTestId('moodle-workspace')).toBeTruthy();
  expect(view.queryByText('Course one')).toBeNull();
  await view.unmount(); await settleMoodleStorage();
});

it('keeps the stored courses on disk when the school session has expired', async () => {
  confirmMoodleSchoolIdentity(123); selectMoodleCourses([1]);
  writeMoodleCache('courses', { courses: [course], nextOffset: 0 }, moodleCacheGeneration());
  writeMoodleCache('state', state, moodleCacheGeneration());
  await persistMoodleSnapshot(); closeMoodleCache(true); await settleMoodleStorage();
  const onClear = jest.fn();
  const view = await renderApp(<MoodleWorkspaceHost labels={labels} onOpenOriginal={jest.fn()}
    onClearReminders={onClear} now={() => now} />, { inScreen: true });
  await waitFor(() => expect(view.getByText('Course one')).toBeTruthy());
  await act(() => mockProps.onNavigationStateChange?.({ url: 'https://l.xmu.edu.my/login/index.php', loading: false } as WebViewNavigation));
  await message({ kind: 'dorm:session', hasPasswordField: true });
  expect(view.getByText('Course one')).toBeTruthy();
  expect(onClear).not.toHaveBeenCalled();
  await view.unmount(); await settleMoodleStorage();
  expect(await peekMoodleSnapshot()).toMatchObject({ userId: 123, courses: [{ id: 1 }] });
});

it('never shows another app account the stored courses', async () => {
  const previous = readTokenSync();
  confirmMoodleSchoolIdentity(123); selectMoodleCourses([1]);
  writeMoodleCache('courses', { courses: [course], nextOffset: 0 }, moodleCacheGeneration());
  await persistMoodleSnapshot();
  try {
    await saveToken('header.' + btoa(JSON.stringify({ id: 9 })) + '.sig');
    expect(await peekMoodleSnapshot()).toBeNull();
  } finally { if (previous === null) await clearToken(); else await saveToken(previous); moodleCacheGeneration(); }
});
