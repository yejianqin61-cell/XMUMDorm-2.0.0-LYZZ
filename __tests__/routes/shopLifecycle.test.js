/** 商城第二、三批的新接口：登录、权限、参数、数据库出错。真实流程在 services/shopOrderWindow.integration.test.js。 */
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET ||= 'shop-lifecycle-test';
jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
jest.mock('../../services/auditLog', () => ({ logAudit: jest.fn() }));
const { query, pool } = require('../../database');
const shop = require('../../services/shop');
const { runUnpaidExpiry } = require('../../services/shopNotify');
const app = express(); app.use(express.json()); app.use('/api/shop', require('../../routes/shop'));

let role;
beforeEach(() => {
  pool.getConnection.mockReset();
  query.mockReset().mockImplementation(async sql => {
    if (sql.includes('FROM shop_merchants')) return [{ id: 1, slug: 'water-home', enabled: 1 }];
    if (sql.includes('shop_merchant_members')) return role === 'merchant' ? [{ user_id: 1 }] : [];
    if (sql.includes('FROM users')) return [{ role, status: 'active' }];
    return [];
  });
});
const call = (method, path, as) => { role = as; const req = request(app)[method](`/api/shop${path}`); return as ? req.set('Authorization', `Bearer ${jwt.sign({ id: 1, role: as }, process.env.JWT_SECRET)}`) : req; };
const connection = (...results) => {
  const execute = jest.fn(); results.forEach(rows => execute.mockResolvedValueOnce([rows])); execute.mockResolvedValue([[]]);
  const conn = { beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(), release: jest.fn(), execute };
  pool.getConnection.mockResolvedValue(conn); return conn;
};

const STUDENT = [['get', '/my-orders'], ['post', '/orders/1/cancel'], ['put', '/orders/1/address']];
const MERCHANT = [['get', '/admin/store'], ['put', '/admin/store'], ['patch', '/admin/products/1/sold-out'], ['delete', '/admin/products/1'], ['post', '/admin/orders/1/step-back'], ['post', '/admin/orders/1/refunded']];
const ADMIN = [['patch', '/admin/stores/1'], ['post', '/admin/stores/1/restore'], ['put', '/admin/stores/1/owner']];

test.each([...STUDENT, ...MERCHANT, ...ADMIN])('未登录 401：%s %s', async (method, path) => expect((await call(method, path)).status).toBe(401));
test.each([...MERCHANT, ...ADMIN])('学生 403：%s %s', async (method, path) => expect((await call(method, path, 'student')).status).toBe(403));
test.each(ADMIN)('商家不能做管理员的事：%s %s', async (method, path) => expect((await call(method, path, 'merchant')).status).toBe(403));

test.each([
  ['patch', '/admin/products/1/sold-out', { sold_out: 1 }, 'merchant'],
  ['put', '/admin/store', { name_zh: '店' }, 'merchant'],
  ['post', '/admin/orders/1/step-back', {}, 'merchant'],
  ['patch', '/admin/stores/1', { enabled: 'no' }, 'admin'],
  ['put', '/admin/stores/1/owner', { username: ' ' }, 'admin'],
  ['get', '/my-orders?page=0', undefined, 'student'],
])('参数不对 400：%s %s', async (method, path, body, as) => expect((await call(method, path, as).send(body)).status).toBe(400));

test.each([['post', '/orders/9/cancel', 'student'], ['post', '/admin/orders/9/step-back', 'merchant'], ['post', '/admin/orders/9/refunded', 'merchant'], ['put', '/admin/stores/9/owner', 'admin']])('找不到 404：%s %s', async (method, path, as) => {
  const conn = connection([]);
  expect((await call(method, path, as).send({ from: 'preparing', username: 'x' })).status).toBe(404); expect(conn.rollback).toHaveBeenCalled();
});

test('数据库出错 500，不泄露细节', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  pool.getConnection.mockRejectedValue(new Error('private'));
  const res = await call('post', '/orders/1/cancel', 'student');
  expect(res.status).toBe(500); expect(JSON.stringify(res.body)).not.toContain('private'); log.mockRestore();
});

test('付款期限：24 小时或截单取较早的，至少留 30 分钟', () => {
  const now = '2026-12-31 20:00:00';
  expect(shop.payDeadline('2027-01-05 12:00:00', now)).toBe('2027-01-01 20:00:00');
  expect(shop.payDeadline('2026-12-31 22:00:00', now)).toBe('2026-12-31 22:00:00');
  expect(shop.payDeadline('2026-12-31 20:05:00', now)).toBe('2026-12-31 20:30:00');
});

test('过期任务：一张出错不影响其他；096 没跑时安静跳过', async () => {
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const conn = connection();
  conn.execute.mockReset().mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ER_LOCK_DEADLOCK' }))
    .mockResolvedValueOnce([[{ id: 2, merchant_id: 1, status: 'pending_verification', pay_by: '2026-01-01 00:00:00', items_json: '[]' }]]).mockResolvedValueOnce([[]]).mockResolvedValue([{}]);
  const done = await shop.expireUnpaid(async () => [{ id: 1 }, { id: 2 }], '2026-01-02 00:00:00');
  expect(done).toEqual([expect.objectContaining({ id: 2, cancelled_by: 'system' })]);
  log.mockClear(); query.mockRejectedValue(Object.assign(new Error('x'), { code: 'ER_BAD_FIELD_ERROR' }));
  await runUnpaidExpiry(); expect(log).not.toHaveBeenCalled(); log.mockRestore();
});

test('信箱文案：取消带原因和退款；商家看到待核实', async () => {
  const { buildShopText } = await import('../../frontend/src/pages/mailboxDisplay.js');
  const latest = { type: 'shop_order_update', extra: { event: 'cancelled', reason: '缺货', refund: 'due' } };
  expect(buildShopText({ isZh: true, latest })).toBe('商家取消了订单：缺货。商家会给你退款。');
  expect(buildShopText({ isZh: true, latest: { type: 'shop_order_new', extra: { orderId: 9 } } })).toContain('#9');
  expect(buildShopText({ isZh: false, latest: { type: 'shop_order_update' } })).toBe('Your order was updated.');
});

test('缺列时回 503，并把接口和错误码写进日志（迁移漏跑要能发现）', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  pool.getConnection.mockRejectedValue(Object.assign(new Error('Unknown column'), { code: 'ER_BAD_FIELD_ERROR', sqlMessage: "Unknown column 'x'" }));
  expect((await call('post', '/orders/1/cancel', 'student')).status).toBe(503);
  expect(log.mock.calls.flat().join(' ')).toMatch(/orders\/:id\/cancel.*ER_BAD_FIELD_ERROR/); log.mockRestore();
});

test('管理员开店：网址名称重复时说清楚', async () => {
  const conn = connection([{ id: 1, role: 'merchant', status: 'active' }], [{ id: 5 }]);
  const res = await call('post', '/merchants', 'admin').send({ slug: 'water-home', name_zh: '店', name_en: 'S', username: 'm' });
  expect(res.status).toBe(409); expect(res.body.message).toContain('网址名称已被使用'); expect(conn.rollback).toHaveBeenCalled();
});
