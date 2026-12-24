/** #225：四个推送闭环的触发与订阅接口 */
jest.mock('../../database', () => ({ query: jest.fn(), pool: {} }));
jest.mock('../../services/nativePush', () => ({ sendToUser: jest.fn(async () => ({ sent: 1 })), setClassCoverage: jest.fn() }));
jest.mock('../../services/userBlocks', () => ({ hasBlocked: jest.fn(async () => false) }));

const { query } = require('../../database');
const nativePush = require('../../services/nativePush');
const userBlocks = require('../../services/userBlocks');
const events = require('../../services/pushEvents');

beforeEach(() => {
  query.mockReset();
  nativePush.sendToUser.mockClear();
  userBlocks.hasBlocked.mockResolvedValue(false);
});

it('私信推送只带会话号和固定文案', async () => {
  await events.chatMessage({ toUserId: 5, threadId: 37, notificationId: 81 });
  expect(nativePush.sendToUser).toHaveBeenCalledWith(5, expect.objectContaining({
    type: 'marketplace_chat', deepLink: 'marketplace_thread', targetId: 37, body: { zh: '你有新消息', en: 'You have a new message' },
  }));
});

it('接单写站内通知并推给发布者；屏蔽了接单人就两样都没有', async () => {
  query.mockResolvedValueOnce({ insertId: 9 });
  await events.errandTaken({ ownerId: 1, takerId: 2, errandId: 7, title: '取快递' });
  expect(query.mock.calls[0][1]).toEqual([1, 'errand_taken', null, null, 2, expect.stringContaining('/about/errands/7')]);
  expect(nativePush.sendToUser).toHaveBeenCalledWith(1, expect.objectContaining({ type: 'errand_taken', deepLink: 'errand', targetId: 7 }));

  nativePush.sendToUser.mockClear();
  userBlocks.hasBlocked.mockResolvedValue(true);
  await events.errandTaken({ ownerId: 1, takerId: 2, errandId: 7 });
  expect(nativePush.sendToUser).not.toHaveBeenCalled();
});

it('报名截止：占位成功才发，别的进程已发过就跳过', async () => {
  const due = [
    { user_id: 1, activity_id: 3, title: 'A', end_time: new Date(Date.now() + 3600_000) },
    { user_id: 2, activity_id: 3, title: 'A', end_time: new Date(Date.now() + 3600_000) },
  ];
  query
    .mockResolvedValueOnce(due)
    .mockResolvedValueOnce({ affectedRows: 1 })
    .mockResolvedValueOnce({ insertId: 4 })
    .mockResolvedValueOnce({ affectedRows: 0 });
  await events.runDeadlineReminders();
  expect(nativePush.sendToUser).toHaveBeenCalledTimes(1);
  expect(nativePush.sendToUser).toHaveBeenCalledWith(1, expect.objectContaining({ type: 'activity_deadline_reminder', targetId: 3 }));
});

it('课前：本机排到的场次不发，之后的只发给那台安装', async () => {
  // 2026-09-07（周一）07:45 吉隆坡时间，课 08:00 开始
  const now = new Date('2026-09-28T07:35:00+08:00');
  const row = { meeting_id: 11, start_time: '08:00:00', user_id: 1, installation_id: 'install-1' };
  query.mockResolvedValueOnce([{ ...row, class_local_until: new Date('2026-12-01T00:00:00+08:00') }]);
  await events.runNativeClassReminders({ now });
  expect(nativePush.sendToUser).not.toHaveBeenCalled();

  query.mockResolvedValueOnce([{ ...row, class_local_until: new Date('2026-09-01T00:00:00+08:00') }]).mockResolvedValueOnce({ affectedRows: 1 });
  await events.runNativeClassReminders({ now });
  expect(nativePush.sendToUser).toHaveBeenCalledWith(1, expect.objectContaining({ type: 'class_reminder', targetId: 11 }), { installationId: 'install-1' });
});
