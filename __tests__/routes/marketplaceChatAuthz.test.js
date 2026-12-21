// #213 / TD-52：私信线程只允许买卖双方访问；非参与者、管理员一律 403，且不产生任何写入。
const express = require('express');
const supertest = require('supertest');

let mockUser = { id: 7, role: 'student' };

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
jest.mock('../../services/notificationService', () => ({ createNotification: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../middleware/auth', () => (req, _res, next) => {
  req.user = { ...mockUser };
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

const SELLER = 21;
const BUYER = 22;
const STRANGER = 99;
const thread = { id: 11, item_id: 5, seller_user_id: SELLER, buyer_user_id: BUYER, item_title: 'desk', item_price: 10, item_status: 'on_sale', item_deleted_at: null };

const asUser = (id, role = 'student') => { mockUser = { id, role }; };
const writes = () => query.mock.calls.filter(([sql]) => /^\s*(INSERT|UPDATE|DELETE)/i.test(sql));

beforeEach(() => {
  query.mockReset();
  asUser(STRANGER);
});

describe('GET /chat/threads/:threadId/messages', () => {
  it('threadId 不合法 → 400，不查库', async () => {
    const res = await supertest(app()).get('/api/marketplace/chat/threads/abc/messages');
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('线程不存在 → 404', async () => {
    query.mockResolvedValueOnce([]);
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages');
    expect(res.status).toBe(404);
  });

  it('无关用户 → 403，且没有读取消息表', async () => {
    query.mockResolvedValueOnce([thread]);
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages');
    expect(res.status).toBe(403);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('管理员不是参与者 → 403', async () => {
    asUser(1, 'admin');
    query.mockResolvedValueOnce([thread]);
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages');
    expect(res.status).toBe(403);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each([['卖家', SELLER], ['买家', BUYER]])('%s → 200', async (_n, id) => {
    asUser(id);
    query.mockResolvedValueOnce([thread]).mockResolvedValueOnce([]);
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages');
    expect(res.status).toBe(200);
  });

  it('数据库出错 → 500，不泄露内部信息', async () => {
    query.mockRejectedValueOnce(new Error('secret sql detail'));
    const res = await supertest(app()).get('/api/marketplace/chat/threads/11/messages');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});

describe('POST /chat/threads/:threadId/messages', () => {
  it('threadId 不合法 → 400', async () => {
    const res = await supertest(app()).post('/api/marketplace/chat/threads/0/messages').send({ content: 'hi' });
    expect(res.status).toBe(400);
  });

  it('内容为空 → 400', async () => {
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/messages').send({ content: '  ' });
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('线程不存在 → 404', async () => {
    query.mockResolvedValueOnce([]);
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/messages').send({ content: 'hi' });
    expect(res.status).toBe(404);
  });

  it('无关用户 → 403，没有写入', async () => {
    query.mockResolvedValueOnce([thread]);
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/messages').send({ content: 'hi' });
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  it('管理员不能冒充卖家代发 → 403，没有写入', async () => {
    asUser(1, 'admin');
    query.mockResolvedValueOnce([thread]);
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/messages').send({ content: 'hi' });
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  it.each([['卖家', SELLER], ['买家', BUYER]])('%s 发送 → 201，消息写在自己名下', async (_n, id) => {
    asUser(id);
    query.mockResolvedValueOnce([thread]).mockResolvedValue({ insertId: 100, affectedRows: 1 });
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/messages').send({ content: 'hi' });
    expect(res.status).toBe(201);
    const insert = writes().find(([sql]) => /INSERT INTO marketplace_chat_messages/.test(sql));
    expect(insert[1]).toEqual([11, id, 'hi']);
  });

  it('数据库出错 → 500', async () => {
    asUser(BUYER);
    query.mockResolvedValueOnce([thread]).mockRejectedValueOnce(new Error('boom'));
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/messages').send({ content: 'hi' });
    expect(res.status).toBe(500);
  });
});

describe('POST /chat/threads/:threadId/read', () => {
  it('threadId 不合法 → 400', async () => {
    const res = await supertest(app()).post('/api/marketplace/chat/threads/x/read');
    expect(res.status).toBe(400);
  });

  it('线程不存在 → 404', async () => {
    query.mockResolvedValueOnce([]);
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/read');
    expect(res.status).toBe(404);
  });

  it.each([['无关用户', STRANGER, 'student'], ['管理员', 1, 'admin']])('%s → 403，不改已读状态', async (_n, id, role) => {
    asUser(id, role);
    query.mockResolvedValueOnce([thread]);
    const res = await supertest(app()).post('/api/marketplace/chat/threads/11/read');
    expect(res.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });

  it('卖家只改卖家侧已读，买家只改买家侧', async () => {
    asUser(SELLER);
    query.mockResolvedValueOnce([thread]).mockResolvedValue({ affectedRows: 0 });
    let res = await supertest(app()).post('/api/marketplace/chat/threads/11/read');
    expect(res.status).toBe(200);
    expect(writes().some(([sql]) => /seller_last_read_at/.test(sql))).toBe(true);
    expect(writes().some(([sql]) => /SET buyer_last_read_at/.test(sql))).toBe(false);

    query.mockReset();
    asUser(BUYER);
    query.mockResolvedValueOnce([thread]).mockResolvedValue({ affectedRows: 0 });
    res = await supertest(app()).post('/api/marketplace/chat/threads/11/read');
    expect(res.status).toBe(200);
    expect(writes().some(([sql]) => /SET buyer_last_read_at/.test(sql))).toBe(true);
  });
});

describe('GET /items/:id/chat/threads（卖家看某商品的买家列表）', () => {
  const item = { id: 5, title: 'desk', seller_user_id: SELLER };

  it('id 不合法 → 400', async () => {
    const res = await supertest(app()).get('/api/marketplace/items/abc/chat/threads');
    expect(res.status).toBe(400);
  });

  it('商品不存在 → 404', async () => {
    query.mockResolvedValueOnce([]);
    const res = await supertest(app()).get('/api/marketplace/items/5/chat/threads');
    expect(res.status).toBe(404);
  });

  it.each([['买家', BUYER, 'student'], ['无关用户', STRANGER, 'student'], ['管理员', 1, 'admin']])('%s → 403，不读线程表', async (_n, id, role) => {
    asUser(id, role);
    query.mockResolvedValueOnce([item]);
    const res = await supertest(app()).get('/api/marketplace/items/5/chat/threads');
    expect(res.status).toBe(403);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('卖家 → 200', async () => {
    asUser(SELLER);
    query.mockResolvedValueOnce([item]).mockResolvedValueOnce([]);
    const res = await supertest(app()).get('/api/marketplace/items/5/chat/threads');
    expect(res.status).toBe(200);
  });
});

describe('POST /items/:id/chat/messages（买家发起）', () => {
  it('卖家不能给自己的商品发起买家对话 → 400', async () => {
    asUser(SELLER);
    query.mockResolvedValueOnce([{ id: 5, title: 'desk', seller_user_id: SELLER }]);
    const res = await supertest(app()).post('/api/marketplace/items/5/chat/messages').send({ content: 'hi' });
    expect(res.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
});

describe('GET /items/:id/chat/thread（只看自己作为买家的线程）', () => {
  it('查询条件绑定当前用户，不能用 id 读到别人的线程', async () => {
    asUser(BUYER);
    query.mockResolvedValueOnce([]);
    const res = await supertest(app()).get('/api/marketplace/items/5/chat/thread');
    expect(res.status).toBe(200);
    expect(query.mock.calls[0][1]).toEqual([5, BUYER]);
  });
});
