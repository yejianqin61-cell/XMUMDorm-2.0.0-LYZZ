/** #227：静音只挡推送 */
jest.mock('../../database', () => ({ query: jest.fn(), pool: {} }));
const { query } = require('../../database');
const nativePush = require('../../services/nativePush');

beforeEach(() => query.mockReset());

it('静音的类别不发推送；没有表视为没静音', async () => {
  process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'p', client_email: 'a@b.c', private_key: 'k' });
  query.mockResolvedValueOnce([{ category: 'chat' }]);
  await expect(nativePush.sendToUser(1, { type: 'marketplace_chat' })).resolves.toEqual({ sent: 0, skipped: 'muted' });
  query.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ER_NO_SUCH_TABLE' }));
  await expect(nativePush.listMuted(1)).resolves.toEqual([]);
  delete process.env.FCM_SERVICE_ACCOUNT_JSON;
});

it('只接受四个类别和布尔值', async () => {
  expect((await nativePush.setMuted(1, 'ads', true)).error).toBeTruthy();
  expect((await nativePush.setMuted(1, 'chat', 'yes')).error).toBeTruthy();
  await nativePush.setMuted(1, 'chat', true);
  expect(query.mock.calls[0][1]).toEqual([1, 'chat']);
});
