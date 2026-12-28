/** 日记月历：日期按数据库里的字面值返回，⛔ 不经 JS Date（非 UTC 服务器会差一天）。 */
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn(), pool: {} }));
const { query } = require('../../database');
const { getJwtSecret } = require('../../utils/jwtSecret');

const app = express();
app.use(express.json());
app.use('/api/diary', require('../../routes/diary'));
const auth = { Authorization: `Bearer ${jwt.sign({ id: 1, role: 'student' }, getJwtSecret())}` };

beforeEach(() => {
  query.mockReset();
  query.mockImplementation(async (sql) => {
    if (sql.startsWith('SELECT status')) return [{ status: 'active' }];
    if (sql.includes('CHAR_LENGTH(content)')) return [{ date: '2026-12-01', len: 3 }];
    return [];
  });
});

it('月历返回字面日期', async () => {
  const res = await request(app).get('/api/diary/month?year=2026&month=12').set(auth);
  expect(res.status).toBe(200);
  expect(res.body.data).toEqual([{ date: '2026-12-01', len: 3 }]);
  expect(query.mock.calls.at(-1)[0]).toContain('CAST(date AS CHAR) AS date');
});

it('未登录 401', async () => {
  const res = await request(app).get('/api/diary/month?year=2026&month=12');
  expect(res.status).toBe(401);
});
