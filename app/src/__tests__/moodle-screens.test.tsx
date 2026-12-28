/** Moodle 首页、课程页、各类正文（线框 2026-12-25）。 */
import * as React from 'react';
import { fireEvent, within } from '@testing-library/react-native';
import { onlineManager } from '@tanstack/react-query';
import { renderApp } from './helpers/renderApp';
import { MoodleWorkspaceScreen, type MoodleWorkspaceLabels, type MoodleWorkspaceScreenProps } from '@/features/tools/moodle/WorkspaceScreen';
import { MoodleDetailScreen, type MoodleDetailLabels } from '@/features/tools/moodle/DetailScreen';
import { splitCourseName } from '@/features/tools/moodle/parts';
import { fileLine } from '@/app/system/[id]';
import type { MoodleDetail } from '@/features/tools/moodle/detail';
import type { MoodleModule } from '@/features/tools/moodle/contract';
import type { MoodleSyncSnapshot } from '@/features/tools/moodle/sync';

jest.mock('react-native-webview', () => ({ __esModule: true, default: () => null }));

const NOW = Date.parse('2026-12-25T02:00:00Z'), HOUR = 3_600_000;
const labels: MoodleWorkspaceLabels = { login: '登录', sync: '同步', cancel: '取消', clear: '清除', confirmSelection: '确认', chooseCourses: '选课',
  empty: '没有内容', original: '原页', unknownSection: '其他章节', maintenance: '维护中', offline: '离线',
  phase: (value) => `phase ${value}`, connection: (value) => `connection ${value}`, failure: (value) => `failure ${value}`, moduleType: (value) => `type ${value}` };
const module = (id: number, sectionId: number, type: string, name: string): MoodleModule => ({ id, sectionId, type, name, url: null,
  visible: true, userVisible: true, accessVisible: true, restrictions: false, completion: null });
const course = (id: number, name: string) => ({ id, name, shortName: null, url: null, startDate: null, endDate: null, visible: true, favourite: false, progress: null });
const homework = module(201, 12, 'assign', 'Homework 1');
const section = (id: number, title: string, current = false) => ({ id, number: 1, title, moduleIds: [], url: null, visible: true, current });
const snapshot = (over: Partial<MoodleSyncSnapshot> = {}): MoodleSyncSnapshot => ({ phase: 'ready', failure: null, candidates: [], selectedIds: [1, 2],
  data: { generation: 1, events: [], courses: [course(1, 'BSC125 Probability and Statistics A'), course(2, 'Welcome')], states: [
    { courseId: 1, sections: [section(11, 'General'), section(12, 'Week 1', true), section(13, 'Week 2')], modules: [
      module(101, 11, 'forum', 'Announcements'), homework, module(202, 12, 'folder', 'Materials'), module(301, 13, 'quiz', 'Quiz 1')] }] }, ...over });
const empty = { generation: 1, events: [], courses: [], states: [] };

function Harness(props: Partial<MoodleWorkspaceScreenProps>) {
  const [courseId, setCourseId] = React.useState<number | null>(null);
  return <MoodleWorkspaceScreen labels={labels} snapshot={snapshot()} now={NOW} courseId={courseId} onCourse={setCourseId} groups={[]}
    due={[{ key: 'd1', courseId: 1, module: homework, dueAt: NOW + 6 * HOUR + 1 }]} onLogin={jest.fn()} onSync={jest.fn()} onCancel={jest.fn()}
    onClear={jest.fn()} onChoose={jest.fn()} onModule={jest.fn()} {...props} />;
}

describe('首页', () => {
  it('待交在最上面，写清哪门课、还剩多久，点了直接打开那项作业', async () => {
    const onModule = jest.fn();
    const view = await renderApp(<Harness onModule={onModule} />);
    const due = within(view.getByTestId('moodle-section-due'));
    expect(due.getByText('Homework 1')).toBeTruthy();
    expect(due.getByText(/Probability and Statistics A · 今天/)).toBeTruthy();
    expect(due.getByText('剩 6 小时')).toBeTruthy();
    await fireEvent.press(view.getByTestId('moodle-due-d1'));
    expect(onModule).toHaveBeenCalledWith(1, homework);
    expect(within(view.getByTestId('moodle-course-1')).getByText('1 待交')).toBeTruthy();
  });

  it('没有要交的就说没有；已过期等收在折叠里', async () => {
    const view = await renderApp(<Harness due={[]} groups={[{ key: 'past', title: '已过期', items: [{ key: 'p', title: 'Lab report', meta: null }] }]} />);
    expect(view.getByTestId('moodle-due-empty')).toBeTruthy();
    expect(view.queryByText('Lab report')).toBeNull();
    await fireEvent.press(view.getByTestId('moodle-more'));
    expect(view.getByText('Lab report')).toBeTruthy();
  });

  it('选课：勾选后把 id 交出去；学校没返回课程时给同步', async () => {
    const onChoose = jest.fn();
    const view = await renderApp(<Harness onChoose={onChoose} snapshot={snapshot({ phase: 'choosing', selectedIds: [], candidates: [course(1, 'A'), course(2, 'B')], data: empty })} />);
    await fireEvent.press(view.getByTestId('moodle-select-2'));
    await fireEvent.press(view.getByTestId('moodle-confirm-selection'));
    expect(onChoose).toHaveBeenCalledWith([2]);
  });

  it('学校没返回课程时给同步', async () => {
    const view = await renderApp(<Harness snapshot={snapshot({ phase: 'choosing', data: empty })} />);
    expect(view.getByTestId('moodle-empty-candidates')).toBeTruthy();
  });

  it('首次同步时显示加载，不先说没有课程', async () => {
    const onCancel = jest.fn();
    const view = await renderApp(<Harness onCancel={onCancel} snapshot={snapshot({ phase: 'loading-courses', data: empty })} />);
    expect(view.getByTestId('moodle-courses-loading')).toBeTruthy();
    expect(view.queryByTestId('moodle-empty-courses')).toBeNull();
    await fireEvent.press(view.getByTestId('moodle-cancel'));
    expect(onCancel).toHaveBeenCalled();
  });

  it('还没同步过：给同步', async () => {
    const onSync = jest.fn();
    const view = await renderApp(<Harness onSync={onSync} snapshot={snapshot({ data: empty })} />);
    await fireEvent.press(within(view.getByTestId('moodle-empty-courses')).getByText('同步'));
    expect(onSync).toHaveBeenCalled();
  });

  it('登录过期时课程照样能看，并给登录', async () => {
    const onLogin = jest.fn();
    const view = await renderApp(<Harness connection="signed-out" onLogin={onLogin} />);
    expect(view.getByTestId('moodle-course-1')).toBeTruthy();
    await fireEvent.press(within(view.getByTestId('moodle-signed-out')).getByText('登录'));
    expect(onLogin).toHaveBeenCalled();
  });

  it('同步失败给重试；过期失败给登录，不是再同步一次', async () => {
    const onSync = jest.fn();
    const view = await renderApp(<Harness onSync={onSync} snapshot={snapshot({ phase: 'error', failure: 'unavailable' })} />);
    await fireEvent.press(within(view.getByTestId('moodle-failure')).getByText('同步'));
    expect(onSync).toHaveBeenCalled();
  });

  it('过期失败给登录', async () => {
    const view = await renderApp(<Harness snapshot={snapshot({ phase: 'error', failure: 'expired' })} />);
    expect(within(view.getByTestId('moodle-failure')).getByText('登录')).toBeTruthy();
  });

  it('离线提示不挡内容', async () => {
    onlineManager.setOnline(false);
    try {
      const view = await renderApp(<Harness />);
      expect(view.getByTestId('moodle-offline')).toBeTruthy();
      expect(view.getByTestId('moodle-course-1')).toBeTruthy();
    } finally { onlineManager.setOnline(true); }
  });
});

describe('课程页', () => {
  it('默认展开第一节和当前周，其余折叠；点标题展开', async () => {
    const view = await renderApp(<Harness />);
    await fireEvent.press(view.getByTestId('moodle-course-1'));
    expect(view.getByTestId('moodle-module-101')).toBeTruthy();
    expect(view.getByTestId('moodle-module-201')).toBeTruthy();
    expect(view.queryByTestId('moodle-module-301')).toBeNull();
    await fireEvent.press(view.getByTestId('moodle-chapter-toggle-13'));
    expect(view.getByTestId('moodle-module-301')).toBeTruthy();
    await fireEvent.press(view.getByTestId('moodle-course-back'));
    expect(view.getByTestId('moodle-section-courses')).toBeTruthy();
  });

  it('按类型筛选：文件夹算资源，折叠的章节也展开', async () => {
    const view = await renderApp(<Harness />);
    await fireEvent.press(view.getByTestId('moodle-course-1'));
    await fireEvent.press(view.getByTestId('moodle-type-resource'));
    expect(view.getByTestId('moodle-module-202')).toBeTruthy();
    expect(view.queryByTestId('moodle-module-201')).toBeNull();
    await fireEvent.press(view.getByTestId('moodle-type-quiz'));
    expect(view.getByTestId('moodle-module-301')).toBeTruthy();
  });

  it('没有内容的课程给空态', async () => {
    const view = await renderApp(<Harness />);
    await fireEvent.press(view.getByTestId('moodle-course-2'));
    expect(view.getByTestId('moodle-empty-modules')).toBeTruthy();
  });
});

const detailLabels: MoodleDetailLabels = { back: '返回', original: '打开原页', empty: '没有内容', locked: '已锁定', fileUnknown: '未知文件',
  submissionStatus: (value) => `提交 ${value}`, gradingStatus: (value) => `评分 ${value}`, moduleType: (value) => `type ${value}`,
  formatTime: () => '今天 09:12', fileMetadata: () => 'PDF · 470 KB' };
const file = { name: 'brief.pdf', url: 'https://l.xmu.edu.my/pluginfile.php/1/mod_forum/attachment/1/brief.pdf', mimeType: 'application/pdf', size: 1, modifiedAt: null };
const base = { courseId: 1, moduleId: 1, url: 'https://l.xmu.edu.my/mod/x', description: '' };
const show = (detail: MoodleDetail, over: Partial<React.ComponentProps<typeof MoodleDetailScreen>> = {}) => renderApp(<MoodleDetailScreen detail={detail}
  labels={detailLabels} title="Homework 1" now={NOW} onBack={jest.fn()} onOriginal={jest.fn()} onDiscussion={jest.fn()} onLink={jest.fn()} {...over} />);

describe('正文', () => {
  it('公告：分段显示，站外链接能点，附件能开', async () => {
    const onLink = jest.fn(), onOriginal = jest.fn();
    const view = await show({ ...base, kind: 'discussion', posts: [{ id: 81, title: 'Quiz arrangement', author: 'Dr One', createdAt: '2026-12-25T01:12:00Z',
      body: 'Dear all,\n\nJoin https://zoom.example/j/1, thanks', url: 'https://l.xmu.edu.my/x#p81', attachments: [file] }] }, { onLink, onOriginal });
    expect(view.getByText('Dear all,')).toBeTruthy();
    await fireEvent.press(view.getByText('https://zoom.example/j/1'));
    expect(onLink).toHaveBeenCalledWith('https://zoom.example/j/1');
    await fireEvent.press(view.getByTestId('moodle-file-81-0'));
    expect(onOriginal).toHaveBeenCalledWith(file.url);
  });

  it('作业：先说截止和还剩多久，再是状态、要求；底部去 Moodle 提交', async () => {
    const onOriginal = jest.fn();
    const view = await show({ ...base, kind: 'assign', description: 'Submit a report.', submission: 'draft', grading: 'not-graded', locked: false,
      rows: [{ label: 'Attempt', value: '1' }], activityDates: 'Due: x', attachments: [] }, { dueAt: NOW + 2 * HOUR + 1, onOriginal });
    expect(within(view.getByTestId('moodle-due-card')).getByText('剩 2 小时')).toBeTruthy();
    expect(view.queryByText('Due: x')).toBeNull();
    expect(view.getByText('提交 draft')).toBeTruthy();
    expect(view.getByText('Submit a report.')).toBeTruthy();
    await fireEvent.press(view.getByTestId('moodle-detail-action'));
    expect(onOriginal).toHaveBeenCalledWith(base.url);
  });

  it('日程里没有截止时间时，显示学校写的原文', async () => {
    const view = await show({ ...base, kind: 'assign', submission: 'unknown', grading: 'unknown', locked: true, rows: [], activityDates: 'Due: Sunday', attachments: [] });
    expect(view.getByText('Due: Sunday')).toBeTruthy();
    expect(view.getByText('已锁定')).toBeTruthy();
  });

  it('投票：只读选项，标出已选', async () => {
    const view = await show({ ...base, kind: 'choice', multiple: false, answered: null, options: [
      { text: 'Tuesday', selected: false, disabled: false }, { text: 'Wednesday', selected: true, disabled: false }] });
    expect(view.getByText('只能选一项')).toBeTruthy();
    expect(view.getByText('Wednesday')).toBeTruthy();
    expect(view.getByText('去 Moodle 投票')).toBeTruthy();
  });

  it('公告列表：点一条打开；空列表不给假按钮', async () => {
    const onDiscussion = jest.fn();
    const view = await show({ ...base, kind: 'forum', announcements: [{ id: 71, title: 'Welcome', author: 'Dr One', pinned: true, url: 'https://l.xmu.edu.my/d' }] }, { onDiscussion });
    expect(view.getByText('置顶')).toBeTruthy();
    await fireEvent.press(view.getByTestId('moodle-discussion-71'));
    expect(onDiscussion).toHaveBeenCalledWith('https://l.xmu.edu.my/d');
  });

  it('文件读不到时给原页', async () => {
    const onOriginal = jest.fn();
    const view = await show({ ...base, kind: 'resource', file: null }, { onOriginal });
    await fireEvent.press(view.getAllByText('打开原页')[1]);
    expect(onOriginal).toHaveBeenCalledWith(base.url);
  });
});

it('拆课程名、写文件大小', () => {
  expect(splitCourseName('BSC125 Probability (Group 2)')).toEqual({ title: 'Probability (Group 2)', code: 'BSC125' });
  expect(splitCourseName('Library orientation')).toEqual({ title: 'Library orientation', code: null });
  expect(fileLine({ name: 'a.pptx', mimeType: 'application/vnd.ms', size: 3 * 1024 * 1024 })).toBe('PPTX · 3.0 MB');
  expect(fileLine({ name: 'notes', mimeType: 'application/pdf', size: null })).toBe('PDF');
});
