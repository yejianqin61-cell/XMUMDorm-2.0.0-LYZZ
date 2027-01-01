/** #207 账号注销：端点、冷静期拦截、执行回滚。真库全流程另行手工验证过。 */
const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
const { query, pool } = require('../../database');
const service = require('../../services/accountDeletion');
const { getJwtSecret } = require('../../utils/jwtSecret');

const app = express();
app.use(express.json());
app.use('/api/auth', require('../../routes/auth'));
app.use('/api/users', require('../../routes/users'));

const HASH = bcrypt.hashSync('right-pass', 4);
const bearer = () => ({ Authorization: `Bearer ${jwt.sign({ id: 1, role: 'student' }, getJwtSecret())}` });

let state;
beforeEach(() => {
  state = { pending: null, role: 'student', orders: 0, restored: 1, failOn: null };
  query.mockReset();
  query.mockImplementation(async (sql) => {
    if (state.failOn && sql.includes(state.failOn)) throw new Error('db down');
    if (sql.startsWith('SELECT status, deletion_scheduled_at')) return [{ status: 'active', deletion_scheduled_at: state.tokenPending }];
    if (sql.includes("refund_status = 'due'")) return [{ n: state.refunds || 0 }];
    if (sql.includes('FROM shop_orders')) return [{ n: state.orders }];
    if (sql.startsWith('SELECT id, role, password_hash')) return [{ id: 1, role: state.role, password_hash: HASH, deletion_scheduled_at: state.pending }];
    if (sql.includes('deletion_requested_at = NOW()')) { state.pending = '2026-12-28T00:00:00.000Z'; return { affectedRows: 1 }; }
    if (sql.includes('deletion_requested_at = NULL')) return { affectedRows: state.restored };
    if (sql.includes('FROM users WHERE email')) return [{ id: 1, status: 'active', password_hash: HASH, deletion_scheduled_at: state.pending }];
    return [];
  });
});

const apply = (body) => request(app).post('/api/users/me/deletion').set(bearer()).send(body);

describe('POST /api/users/me/deletion', () => {
  it('201 返回预定执行时间', async () => {
    const res = await apply({ password: 'right-pass' });
    expect(res.status).toBe(201);
    expect(res.body.data.scheduled_at).toBe('2026-12-28T00:00:00.000Z');
  });
  it('409 还有订单等商家退款时不能注销', async () => {
    state.refunds = 1;
    const res = await apply({ password: 'right-pass' });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('退款');
  });
  it('401 未登录 / 密码错误', async () => {
    expect((await request(app).post('/api/users/me/deletion').send({ password: 'x' })).status).toBe(401);
    const res = await apply({ password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('WRONG_PASSWORD');
  });
  it('400 缺密码', async () => expect((await apply({})).status).toBe(400));
  it('403 商家账号', async () => {
    state.role = 'merchant';
    const res = await apply({ password: 'right-pass' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ROLE_NOT_ALLOWED');
    expect(state.pending).toBeNull();
  });
  it('409 有进行中订单', async () => {
    state.orders = 2;
    const res = await apply({ password: 'right-pass' });
    expect(res.status).toBe(409);
    expect(res.body.data.blockers[0]).toMatchObject({ code: 'ACTIVE_ORDERS', count: 2 });
    expect(state.pending).toBeNull();
  });
  it('500 数据库错误', async () => {
    state.failOn = 'password_hash';
    expect((await apply({ password: 'right-pass' })).status).toBe(500);
  });
});

describe('GET / DELETE', () => {
  it('GET 返回阻塞项；401；500', async () => {
    state.orders = 1;
    const res = await request(app).get('/api/users/me/deletion').set(bearer());
    expect(res.body.data).toMatchObject({ eligible: false, cooling_days: 7 });
    expect((await request(app).get('/api/users/me/deletion')).status).toBe(401);
    state.failOn = 'shop_orders';
    expect((await request(app).get('/api/users/me/deletion').set(bearer())).status).toBe(500);
  });
  it('旧的立即软注销已废止', async () => {
    const res = await request(app).delete('/api/users/me').set(bearer());
    expect(res.status).toBe(410);
    expect(query.mock.calls.some(([sql]) => sql.startsWith('UPDATE users'))).toBe(false);
  });
});

describe('冷静期内', () => {
  it('旧令牌被拒', async () => {
    state.tokenPending = '2026-12-28';
    const res = await request(app).get('/api/users/me/deletion').set(bearer());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_PENDING_DELETION');
  });
  it('密码正确也不发令牌', async () => {
    state.pending = '2026-12-28';
    const res = await request(app).post('/api/auth/login').send({ email: 'a@b.c', password: 'right-pass' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_PENDING_DELETION');
    expect(res.body.token).toBeUndefined();
  });
  it('086 未执行时鉴权退回只查 status，不整站 503', async () => {
    const impl = query.getMockImplementation();
    query.mockImplementation(async (sql, p) => {
      if (sql.startsWith('SELECT status, deletion_scheduled_at')) throw Object.assign(new Error('x'), { code: 'ER_BAD_FIELD_ERROR' });
      if (sql.startsWith('SELECT status FROM users')) return [{ status: 'active' }];
      return impl(sql, p);
    });
    expect((await request(app).get('/api/users/me/deletion').set(bearer())).status).toBe(200);
  });
});

describe('POST /api/auth/restore-account', () => {
  const restore = (body) => request(app).post('/api/auth/restore-account').send(body);
  it('200 / 400 / 401 / 409 / 500', async () => {
    expect((await restore({ email: 'a@b.c', password: 'right-pass' })).status).toBe(200);
    expect((await restore({ email: 'a@b.c' })).status).toBe(400);
    expect((await restore({ email: 'a@b.c', password: 'wrong' })).status).toBe(401);
    state.restored = 0;
    expect((await restore({ email: 'a@b.c', password: 'right-pass' })).status).toBe(409);
    state.failOn = 'FROM users';
    expect((await restore({ email: 'a@b.c', password: 'right-pass' })).status).toBe(500);
  });
});

describe('executeDeletion', () => {
  const connection = (execute) => ({ beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(), release: jest.fn(), execute: jest.fn(execute) });

  it('任一步失败整体回滚', async () => {
    const conn = connection(async (sql) => {
      if (sql.startsWith('SELECT id, email')) return [[{ id: 1, email: 'a@b.c' }]];
      if (sql.startsWith('DELETE FROM todos')) throw new Error('boom');
      return [{}];
    });
    pool.getConnection.mockResolvedValue(conn);
    await expect(service.executeDeletion(1)).rejects.toThrow('boom');
    expect(conn.rollback).toHaveBeenCalled();
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalled();
  });
  it('未到期或已撤销时什么都不做', async () => {
    const conn = connection(async () => [[]]);
    pool.getConnection.mockResolvedValue(conn);
    await expect(service.executeDeletion(1)).resolves.toBe(false);
    expect(conn.execute).toHaveBeenCalledTimes(1);
  });
  it('不勾选删内容时不动公开内容；缺表跳过', async () => {
    const conn = connection(async (sql) => {
      if (sql.startsWith('SELECT id, email')) return [[{ id: 1, email: null, deletion_delete_content: 0 }]];
      if (sql.includes('diaries')) throw Object.assign(new Error('x'), { code: 'ER_NO_SUCH_TABLE' });
      return [{}];
    });
    pool.getConnection.mockResolvedValue(conn);
    await expect(service.executeDeletion(1)).resolves.toEqual({ avatar: null });
    expect(conn.execute.mock.calls.some(([sql]) => sql.startsWith('UPDATE posts'))).toBe(false);
    expect(conn.commit).toHaveBeenCalled();
  });
});
