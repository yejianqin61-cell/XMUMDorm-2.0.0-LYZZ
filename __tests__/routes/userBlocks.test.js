/** #210 全局屏蔽：端点、服务、每类入口「被屏蔽者的内容不出现」。真库全流程另行手工验证过。 */
const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
const { query, pool } = require('../../database');
const userBlocks = require('../../services/userBlocks');
const { getJwtSecret } = require('../../utils/jwtSecret');

const app = express();
app.use(express.json());
for (const name of ['users', 'posts', 'square', 'marketplace', 'errands', 'notifications', 'clubs', 'handbook']) {
  app.use(`/api/${name}`, require(`../../routes/${name}`));
}

const ME = 1;
const BLOCKED = 2;
const OTHER = 3;
const auth = () => ({ Authorization: `Bearer ${jwt.sign({ id: ME, role: 'student' }, getJwtSecret())}` });
const conn = { beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(), release: jest.fn(), execute: jest.fn() };
const comments = [
  { id: 10, user_id: BLOCKED, parent_id: null, content: 'hidden' },
  { id: 11, user_id: OTHER, parent_id: null, content: 'shown' },
];

let rows; // 按 SQL 片段给返回值
beforeEach(() => {
  rows = [];
  conn.execute.mockReset().mockResolvedValue([{}]);
  conn.rollback.mockReset();
  pool.getConnection.mockReset().mockResolvedValue(conn);
  query.mockReset();
  query.mockImplementation(async (sql) => {
    const hit = rows.find(([part]) => sql.includes(part));
    if (hit) { if (hit[1] instanceof Error) throw hit[1]; return hit[1]; }
    if (sql.startsWith('SELECT status')) return [{ status: 'active' }];
    if (sql.includes('FROM user_blocks WHERE blocker_id = ?')) return sql.includes('SELECT 1') ? [{ hit: 1 }] : [{ id: BLOCKED }];
    if (sql.includes('COUNT(*)')) return [{ total: 0, cnt: 0 }];
    return [];
  });
});

const filtered = (part) => query.mock.calls.some(([sql, params]) => sql.includes(part) && /NOT IN \(\?\)/.test(sql) && params.includes(BLOCKED));

describe('屏蔽端点', () => {
  const block = (id) => request(app).post(`/api/users/${id}/block`).set(auth());

  it('201，事务里解除关注与招呼', async () => {
    rows = [['SELECT role, status', [{ role: 'student' }]]];
    expect((await block(BLOCKED)).status).toBe(201);
    const sqls = conn.execute.mock.calls.map(([sql]) => sql);
    expect(sqls.some((s) => s.includes('INSERT IGNORE INTO user_blocks'))).toBe(true);
    expect(sqls.some((s) => s.includes('DELETE FROM user_follows'))).toBe(true);
    expect(sqls.some((s) => s.includes('DELETE FROM date_likes'))).toBe(true);
    expect(conn.commit).toHaveBeenCalled();
  });
  it('401 / 400 自己 / 400 管理员 / 404 / 500', async () => {
    expect((await request(app).post('/api/users/2/block')).status).toBe(401);
    expect((await block(ME)).status).toBe(400);
    rows = [['SELECT role, status', [{ role: 'admin' }]]];
    expect((await block(9)).status).toBe(400);
    rows = [['SELECT role, status', []]];
    expect((await block(9)).status).toBe(404);
    rows = [['SELECT role, status', new Error('down')]];
    expect((await block(9)).status).toBe(500);
  });
  it('写入失败回滚', async () => {
    rows = [['SELECT role, status', [{ role: 'student' }]]];
    conn.execute.mockRejectedValueOnce(new Error('down'));
    expect((await block(BLOCKED)).status).toBe(500);
    expect(conn.rollback).toHaveBeenCalled();
  });
  it('解除与列表', async () => {
    expect((await request(app).delete('/api/users/2/block').set(auth())).status).toBe(200);
    expect((await request(app).delete('/api/users/2/block')).status).toBe(401);
    rows = [['FROM user_blocks b JOIN users', [{ id: 2, nickname: 'n', created_at: new Date() }]]];
    const res = await request(app).get('/api/users/me/blocks').set(auth());
    expect(res.body.data).toMatchObject({ hasMore: false, list: [{ id: 2 }] });
    expect((await request(app).get('/api/users/me/blocks?cursor=bad').set(auth())).status).toBe(400);
  });
});

describe('被屏蔽者的内容不出现', () => {
  it.each([
    ['帖子列表', '/api/posts', 'FROM posts p'],
    ['热搜帖', '/api/square/trending/1/posts', 'FROM trending_posts p'],
    ['校园动态', '/api/square/campus-feed', 'FROM campus_posts cp'],
    ['二手列表', '/api/marketplace/items', 'FROM marketplace_items i'],
    ['收藏的二手', '/api/marketplace/me/wants', 'FROM marketplace_item_wants w'],
    ['私信会话', '/api/marketplace/chat/threads', 'FROM marketplace_chat_threads t'],
    ['手册文章列表', '/api/handbook/articles', 'FROM handbook_articles a'],
    ['收藏的手册', '/api/handbook/me/saved', 'FROM handbook_article_saves s'],
    ['跑腿列表', '/api/errands', 'FROM errands e'],
    ['通知列表', '/api/notifications', 'FROM notifications n'],
    ['未读汇总', '/api/notifications/unread-summary', 'FROM notifications'],
  ])('%s', async (_name, url, part) => {
    await request(app).get(url).set(auth());
    expect(filtered(part)).toBe(true);
  });

  it.each([
    ['帖子评论', '/api/posts/5/comments', [['SELECT hidden_by_admin FROM posts', [{ hidden_by_admin: 0 }]], ['FROM comments c', comments]]],
    ['热搜帖评论', '/api/square/trending/posts/5/comments', [['FROM trending_post_comments c', comments]]],
    ['社团活动评论', '/api/clubs/activity/5/comments', [['FROM club_comments c', comments]]],
    ['手册评论', '/api/handbook/articles/5/comments', [['FROM handbook_articles WHERE id', [{ id: 5, status: 'published' }]], ['FROM handbook_comments c', comments]]],
  ])('%s', async (_name, url, fixtures) => {
    rows = fixtures;
    const res = await request(app).get(url).set(auth());
    expect(res.status).toBe(200);
    expect(res.body.data.map((c) => c.content)).toEqual(['shown']);
  });

  it('游客不过滤也不查屏蔽表', async () => {
    await request(app).get('/api/errands');
    expect(query.mock.calls.some(([sql]) => sql.includes('user_blocks'))).toBe(false);
  });
});

describe('互动被拒', () => {
  it('评论屏蔽了我的人的帖子：403，不说被屏蔽', async () => {
    rows = [['SELECT id, user_id, hidden_by_admin FROM posts', [{ id: 5, user_id: OTHER }]]];
    const res = await request(app).post('/api/posts/5/comments').set(auth()).send({ content: 'hi' });
    expect(res.status).toBe(403);
    expect(res.body.message).not.toContain('屏蔽');
    expect(query.mock.calls.some(([sql]) => sql.startsWith('INSERT INTO comments'))).toBe(false);
  });
});

describe('services/userBlocks', () => {
  it('087 未执行时按没有屏蔽处理', async () => {
    rows = [['user_blocks', Object.assign(new Error('x'), { code: 'ER_NO_SUCH_TABLE' })]];
    await expect(userBlocks.blockedIds(ME)).resolves.toEqual([]);
    await expect(userBlocks.hasBlocked(ME, BLOCKED)).resolves.toBe(false);
  });
  it('过滤评论树时连同回复，且不改原数组', () => {
    const tree = [{ user_id: OTHER, replies: [{ user_id: BLOCKED }, { user_id: OTHER }] }];
    expect(userBlocks.filterComments(tree, [BLOCKED])[0].replies).toHaveLength(1);
    expect(tree[0].replies).toHaveLength(2);
  });
});

describe('二手详情返回卖家 id（App 屏蔽入口用，issue 211）', () => {
  it('sellerInfo.id', async () => {
    rows = [['FROM marketplace_items i', [{ id: 5, seller_user_id: OTHER, sellerName: 's', price: 1, views_count: 0 }]]];
    const res = await request(app).get('/api/marketplace/items/5');
    expect(res.body.data.sellerInfo).toEqual({ id: OTHER, name: 's' });
  });
});
