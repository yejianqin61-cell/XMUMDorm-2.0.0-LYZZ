/** 匿名浏览统计（#266）：目标必须存在；窗口期内同一人只记一次 */
const express = require('express');
const supertest = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../database', () => ({ query: jest.fn(), pool: {} }));

const { query } = require('../../database');
const clubsRoutes = require('../../routes/clubs');

const token = jwt.sign({ id: 42, role: 'student' }, process.env.JWT_SECRET || 'your-secret-key-change-in-production');

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/clubs', clubsRoutes);
  return a;
}
const inserts = () => query.mock.calls.filter(([sql]) => sql.startsWith('INSERT INTO club_views'));
const view = (targetId, auth) => {
  const req = supertest(app()).post('/api/clubs/views').send({ targetType: 'post', targetId });
  return auth ? req.set('Authorization', `Bearer ${auth}`) : req;
};

describe('POST /api/clubs/views', () => {
  beforeEach(() => {
    query.mockReset();
    query.mockImplementation(async (sql) => (sql.startsWith('SELECT') ? [{ id: 1 }] : {}));
  });

  it('目标不存在 → 404，不写库', async () => {
    query.mockResolvedValue([]);
    const res = await view(999);
    expect(res.status).toBe(404);
    expect(inserts()).toHaveLength(0);
  });

  it('同一游客重复上报只记一次', async () => {
    await view(101);
    const res = await view(101);
    expect(res.status).toBe(200);
    expect(inserts()).toHaveLength(1);
  });

  it('登录用户与游客分开计，不同目标分开计', async () => {
    await view(102);
    await view(102, token);
    await view(103);
    expect(inserts()).toHaveLength(3);
  });

  it('参数错误 → 400', async () => {
    const res = await supertest(app()).post('/api/clubs/views').send({ targetType: 'x', targetId: 1 });
    expect(res.status).toBe(400);
  });
});
