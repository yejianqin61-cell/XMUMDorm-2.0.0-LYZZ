/** 热搜帖：列表带本人点赞状态、发帖要先同意条款、被隐藏的帖子不可读。 */
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
const { query } = require('../../database');
const { getJwtSecret } = require('../../utils/jwtSecret');

const app = express();
app.use(express.json());
app.use('/api/square', require('../../routes/square'));
const auth = { Authorization: `Bearer ${jwt.sign({ id: 1, role: 'student' }, getJwtSecret())}` };

beforeEach(() => query.mockReset());

function answer(map) {
  query.mockImplementation(async (sql) => {
    const hit = map.find(([part]) => sql.includes(part));
    if (hit) return hit[1];
    if (sql.startsWith('SELECT status')) return [{ status: 'active' }];
    return [];
  });
}

const row = { id: 9, content: 'x', created_at: '2026-12-25', user_id: 2, nickname: 'a' };

it('列表标出本人点过赞的帖子', async () => {
  answer([
    ['COUNT(*) AS total', [{ total: 2 }]],
    ['FROM trending_posts p', [row, { ...row, id: 10 }]],
    ['SELECT post_id FROM trending_post_likes WHERE user_id', [{ post_id: 10 }]],
  ]);
  const res = await request(app).get('/api/square/trending/4/posts').set(auth);
  expect(res.status).toBe(200);
  expect(res.body.data.list.map((item) => item.user_liked)).toEqual([false, true]);
});

it('游客看列表不查点赞记录', async () => {
  answer([['COUNT(*) AS total', [{ total: 1 }]], ['FROM trending_posts p', [row]]]);
  const res = await request(app).get('/api/square/trending/4/posts');
  expect(res.body.data.list[0].user_liked).toBe(false);
  expect(query.mock.calls.some(([sql]) => sql.includes('WHERE user_id = ? AND post_id IN'))).toBe(false);
});

it('没同意条款不能发帖', async () => {
  answer([]);
  const res = await request(app).post('/api/square/trending/4/posts').set(auth).send({ content: 'hi' });
  expect(res.status).toBe(403);
  expect(res.body.code).toBe('TERMS_NOT_ACCEPTED');
  expect(query.mock.calls.some(([sql]) => sql.startsWith('INSERT'))).toBe(false);
});

it('详情查询排除被管理员隐藏的帖子', async () => {
  answer([]);
  const res = await request(app).get('/api/square/trending/posts/9');
  expect(res.body.status).toBe(-1);
  expect(query.mock.calls[0][0]).toContain('p.hidden_by_admin = 0');
});
