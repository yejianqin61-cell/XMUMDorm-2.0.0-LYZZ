// #176：二手留言与点赞。
const express = require('express');
const supertest = require('supertest');

let mockUser = { id: 7, role: 'student' };
let mockBlocked = false;

jest.mock('../../services/userBlocks', () => ({
  ...jest.requireActual('../../services/userBlocks'),
  blockedIds: async () => [],
  hasBlocked: async () => mockBlocked,
  blockedEitherWay: async () => mockBlocked,
}));
jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/termsAcceptance', () => ({ requireCurrentTerms: (_req, _res, next) => next() }));
jest.mock('../../middleware/checkSanction', () => ({ checkSanction: (_req, _res, next) => next() }));
jest.mock('../../middleware/sensitiveWordFilter', () => (_req, _res, next) => next());
jest.mock('../../services/notificationService', () => ({ createNotification: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../middleware/auth', () => (req, res, next) => {
  if (!mockUser) return res.status(401).json({ status: -1 });
  req.user = { ...mockUser };
  next();
});

const { query } = require('../../database');
const { createNotification } = require('../../services/notificationService');
const routes = require('../../routes/marketplace');

const app = express();
app.use(express.json());
app.use('/api/marketplace', routes);
const api = () => supertest(app);
const item = { id: 5, seller_user_id: 21, title: 'desk' };
const noTable = Object.assign(new Error('missing'), { code: 'ER_NO_SUCH_TABLE' });

beforeEach(() => {
  query.mockReset();
  createNotification.mockClear();
  mockUser = { id: 7, role: 'student' };
  mockBlocked = false;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

describe('GET /items/:id/comments', () => {
  it('按时间正序返回；游客看不到删除权限', async () => {
    query.mockResolvedValueOnce([item]).mockResolvedValueOnce([
      { id: 2, user_id: 21, content: 'later', name: 'S' },
      { id: 1, user_id: 7, content: 'first', name: 'A' },
    ]);
    const res = await api().get('/api/marketplace/items/5/comments');
    expect(res.status).toBe(200);
    expect(res.body.data.list.map((c) => c.content)).toEqual(['first', 'later']);
    expect(res.body.data.list[1].is_seller).toBe(true);
    expect(res.body.data.list[0].can_delete).toBe(false);
  });
  it('商品不存在 404；缺表给空列表；数据库出错 500', async () => {
    query.mockResolvedValueOnce([]);
    expect((await api().get('/api/marketplace/items/5/comments')).status).toBe(404);
    query.mockResolvedValueOnce([item]).mockRejectedValueOnce(noTable);
    expect((await api().get('/api/marketplace/items/5/comments')).body.data.list).toEqual([]);
    query.mockRejectedValueOnce(new Error('db'));
    expect((await api().get('/api/marketplace/items/5/comments')).status).toBe(500);
  });
});

describe('POST /items/:id/comments', () => {
  const send = (content) => api().post('/api/marketplace/items/5/comments').send({ content });
  it('201 写入并通知卖家', async () => {
    query.mockResolvedValueOnce([item]).mockResolvedValueOnce({ insertId: 9 });
    const res = await send(' 450 可以吗 ');
    expect(res.status).toBe(201);
    expect(query.mock.calls[1][1]).toEqual([5, 7, '450 可以吗']);
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ userId: 21, type: 'marketplace_comment' }));
  });
  it('401 / 400 / 403 / 404 / 503 / 500', async () => {
    mockUser = null;
    expect((await send('x')).status).toBe(401);
    mockUser = { id: 7 };
    expect((await send('  ')).status).toBe(400);
    expect((await send('x'.repeat(501))).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
    mockBlocked = true;
    query.mockResolvedValueOnce([item]);
    expect((await send('x')).status).toBe(403);
    mockBlocked = false;
    query.mockResolvedValueOnce([]);
    expect((await send('x')).status).toBe(404);
    query.mockResolvedValueOnce([item]).mockRejectedValueOnce(noTable);
    expect((await send('x')).status).toBe(503);
    query.mockRejectedValueOnce(new Error('db'));
    expect((await send('x')).status).toBe(500);
  });
});

describe('DELETE /comments/:commentId', () => {
  const remove = () => api().delete('/api/marketplace/comments/3');
  it('作者可删（逻辑删除），别人 403，不存在 404', async () => {
    query.mockResolvedValueOnce([{ id: 3, user_id: 7 }]).mockResolvedValueOnce({});
    expect((await remove()).status).toBe(200);
    expect(query.mock.calls[1][0]).toMatch(/SET deleted_at/);
    query.mockReset();
    query.mockResolvedValueOnce([{ id: 3, user_id: 8 }]);
    expect((await remove()).status).toBe(403);
    expect(query).toHaveBeenCalledTimes(1);
    query.mockResolvedValueOnce([]);
    expect((await remove()).status).toBe(404);
  });
});

describe('POST /items/:id/like', () => {
  const like = () => api().post('/api/marketplace/items/5/like');
  it('没赞过就加上，赞过就取消', async () => {
    query.mockResolvedValueOnce([item]).mockResolvedValueOnce({ affectedRows: 0 }).mockResolvedValueOnce({}).mockResolvedValueOnce([{ c: 4 }]);
    expect((await like()).body.data).toEqual({ liked: true, likes_count: 4 });
    query.mockReset();
    query.mockResolvedValueOnce([item]).mockResolvedValueOnce({ affectedRows: 1 }).mockResolvedValueOnce([{ c: 3 }]);
    expect((await like()).body.data).toEqual({ liked: false, likes_count: 3 });
  });
  it('401 / 404 / 503', async () => {
    mockUser = null;
    expect((await like()).status).toBe(401);
    mockUser = { id: 7 };
    query.mockResolvedValueOnce([]);
    expect((await like()).status).toBe(404);
    query.mockResolvedValueOnce([item]).mockRejectedValueOnce(noTable);
    expect((await like()).status).toBe(503);
  });
});
