const express = require('express');
const supertest = require('supertest');

// 屏蔽过滤（#210）另有专门用例；这里按「谁也没屏蔽谁」处理，不占用 query 的调用序列
jest.mock('../../services/userBlocks', () => ({
  ...jest.requireActual('../../services/userBlocks'),
  blockedIds: async () => [],
  blockedEitherIds: async () => [],
  hasBlocked: async () => false,
  blockedEitherWay: async () => false,
}));
jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/termsAcceptance', () => ({ requireCurrentTerms: (_req, _res, next) => next() }));
jest.mock('../../middleware/auth', () => (req, _res, next) => {
  req.user = { id: 7, role: 'student' };
  next();
});

const { query } = require('../../database');
const marketplaceRoutes = require('../../routes/marketplace');

function app() {
  const value = express();
  value.use(express.json());
  value.use('/api/marketplace', marketplaceRoutes);
  return value;
}

const message = (id, created_at = `2026-10-09 10:00:${String(id).padStart(2, '0')}`) => ({
  id,
  thread_id: 11,
  sender_user_id: 7,
  content: `message-${id}`,
  created_at,
  username: 'me',
  nickname: null,
  avatar: null,
});

describe('marketplace chat message history cursor', () => {
  beforeEach(() => query.mockReset());

  it('首屏返回升序消息、hasMore 和稳定游标', async () => {
    query.mockResolvedValueOnce([{ id: 11, item_id: 5, seller_user_id: 7, buyer_user_id: 9, item_title: '键盘' }]);
    query.mockResolvedValueOnce(Array.from({ length: 101 }, (_, index) => message(101 - index)));

    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages');

    expect(res.status).toBe(200);
    expect(res.body.data.list).toHaveLength(100);
    expect(res.body.data.list[0].id).toBe(2);
    expect(res.body.data.list[99].id).toBe(101);
    expect(res.body.data.hasMore).toBe(true);
    expect(typeof res.body.data.nextCursor).toBe('string');
  });

  it('带游标请求更早页面，并保留复合排序条件', async () => {
    const cursor = Buffer.from(JSON.stringify({ createdAt: '2026-10-09 10:00:50', id: 50 })).toString('base64url');
    query.mockResolvedValueOnce([{ id: 11, item_id: 5, seller_user_id: 7, buyer_user_id: 9, item_title: '键盘' }]);
    query.mockResolvedValueOnce([message(1)]);

    const res = await supertest(app()).get(`/api/marketplace/chat/threads/11/messages?cursor=${cursor}`);

    expect(res.status).toBe(200);
    expect(res.body.data.hasMore).toBe(false);
    expect(res.body.data.nextCursor).toBeNull();
    expect(query.mock.calls[1][0]).toContain('m.created_at < ? OR (m.created_at = ? AND m.id < ?)');
    expect(query.mock.calls[1][1]).toEqual([11, '2026-10-09 10:00:50', '2026-10-09 10:00:50', 50]);
  });

  it('非法游标返回 400，不访问数据库消息表', async () => {
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages?cursor=bad');
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('超过 500 条消息分页后，每条消息恰好出现一次', async () => {
    const threadRow = { id: 11, item_id: 5, seller_user_id: 7, buyer_user_id: 9, item_title: '键盘' };
    const pages = [
      Array.from({ length: 101 }, (_, index) => message(501 - index)),
      Array.from({ length: 101 }, (_, index) => message(401 - index)),
      Array.from({ length: 101 }, (_, index) => message(301 - index)),
      Array.from({ length: 101 }, (_, index) => message(201 - index)),
      Array.from({ length: 101 }, (_, index) => message(101 - index)),
      [message(1)],
    ];
    for (const page of pages) {
      query.mockResolvedValueOnce([threadRow]).mockResolvedValueOnce(page);
    }

    const ids = [];
    let cursor = null;
    for (;;) {
      const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      const res = await supertest(app()).get(`/api/marketplace/chat/threads/11/messages${suffix}`);
      expect(res.status).toBe(200);
      ids.push(...res.body.data.list.map((row) => row.id));
      if (!res.body.data.hasMore) break;
      cursor = res.body.data.nextCursor;
    }

    expect(ids).toHaveLength(501);
    expect(new Set(ids).size).toBe(501);
    expect([...new Set(ids)].sort((a, b) => a - b)).toEqual(Array.from({ length: 501 }, (_, index) => index + 1));
  });
});

describe('marketplace chat since_id 增量（issue 226）', () => {
  beforeEach(() => query.mockReset());
  const thread = { id: 11, item_id: 5, seller_user_id: 7, buyer_user_id: 9, item_title: '键盘' };

  it('只查更新的消息，按 id 升序返回，不给历史游标', async () => {
    query.mockResolvedValueOnce([thread]);
    query.mockResolvedValueOnce([message(6), message(7)]);
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages?since_id=5');
    expect(res.status).toBe(200);
    expect(res.body.data.list.map((m) => m.id)).toEqual([6, 7]);
    expect(res.body.data.nextCursor).toBeNull();
    expect(query.mock.calls[1][0]).toContain('m.id > ?');
    expect(query.mock.calls[1][0]).toContain('ORDER BY m.id ASC');
    expect(query.mock.calls[1][1]).toEqual([11, 5]);
  });

  it.each(['-1', 'abc', '1.5', ''])('since_id=%s 返回 400', async (value) => {
    const res = await supertest(app()).get(`/api/marketplace/chat/threads/11/messages?since_id=${value}`);
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('since_id 与 cursor 不能同时给', async () => {
    const cursor = Buffer.from(JSON.stringify({ createdAt: '2026-10-09 10:00:50', id: 50 })).toString('base64url');
    const res = await supertest(app()).get(`/api/marketplace/chat/threads/11/messages?since_id=1&cursor=${cursor}`);
    expect(res.status).toBe(400);
  });
});
