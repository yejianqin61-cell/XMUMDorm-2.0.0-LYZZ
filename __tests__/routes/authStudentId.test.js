/** 只填学号也能登录、注册、重置密码；商家用户名不受影响。 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const express = require('express');
const supertest = require('supertest');
const bcrypt = require('bcryptjs');

jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/email', () => ({ sendVerificationEmail: jest.fn().mockResolvedValue(true) }));
jest.mock('../../services/expService', () => ({ grantExp: jest.fn().mockResolvedValue(null) }));
jest.mock('../../services/auditLog', () => ({ logAudit: jest.fn() }));
const { query } = require('../../database');
const { sendVerificationEmail } = require('../../services/email');

const app = express();
app.use(express.json());
app.use('/api/auth', require('../../routes/auth'));
const post = (path, body) => supertest(app).post(`/api/auth/${path}`).send(body);
const user = (id, username, email, password, more = {}) =>
  ({ id, username, email, role: 'student', status: 'active', password_hash: bcrypt.hashSync(password, 4), ...more });

let users;
let codes;
beforeEach(() => {
  users = [
    user(1, 'Jack', 'cst2509054@xmu.edu.my', 'jackpass'),
    user(2, 'water', null, 'shoppass', { role: 'merchant' }),
  ];
  codes = [];
  sendVerificationEmail.mockClear();
  query.mockReset().mockImplementation(async (sql, params = []) => {
    if (sql.includes('(username = ? OR email = ?)')) return users.filter((u) => u.username === params[0] || u.email === params[1]);
    if (/FROM users WHERE email = \?/.test(sql)) return users.filter((u) => u.email === params[0]);
    if (sql.includes('COUNT(*)')) return [{ cnt: 0 }];
    if (sql.startsWith('SELECT')) return codes;
    return { insertId: 9, affectedRows: 1 };
  });
});

it('登录：学号、完整邮箱、用户名都行', async () => {
  for (const body of [{ username: 'CST2509054' }, { email: 'CST2509054' }, { email: 'cst2509054@xmu.edu.my' }, { username: 'Jack' }]) {
    const res = await post('login', { ...body, password: 'jackpass' });
    expect([res.status, res.body.data?.id]).toEqual([200, 1]);
  }
});

it('登录：商家用户名照旧；密码错 401；不存在 401', async () => {
  expect((await post('login', { username: 'water', password: 'shoppass' })).body.data.id).toBe(2);
  expect((await post('login', { username: 'CST2509054', password: 'nope' })).status).toBe(401);
  expect((await post('login', { username: 'AIT0000000', password: 'jackpass' })).status).toBe(401);
});

it('别人的用户名正好是我的学号：各自的密码进各自的账号', async () => {
  users.unshift(user(3, 'CST2509054', 'other@xmu.edu.my', 'otherpass'));
  expect((await post('login', { username: 'CST2509054', password: 'jackpass' })).body.data.id).toBe(1);
  expect((await post('login', { username: 'CST2509054', password: 'otherpass' })).body.data.id).toBe(3);
});

it('注册发码：只填学号，发到完整邮箱；校外邮箱仍被拒', async () => {
  users = [];
  expect((await post('send-verification-code', { email: ' CST2509054 ' })).status).toBe(200);
  expect(sendVerificationEmail.mock.calls[0][0]).toBe('cst2509054@xmu.edu.my');
  for (const email of ['a@qq.com', '张三', 'a b']) expect((await post('send-verification-code', { email })).status).toBe(400);
});

it('重置密码：发码和提交都能只填学号', async () => {
  expect((await post('send-reset-code', { email: 'CST2509054' })).status).toBe(200);
  expect(sendVerificationEmail.mock.calls[0][0]).toBe('cst2509054@xmu.edu.my');
  codes = [{ id: 5, code_hash: bcrypt.hashSync('123456', 4), expires_at: new Date(Date.now() + 60000), used_at: null }];
  const res = await post('reset-password', { email: 'CST2509054', verification_code: '123456', new_password: 'newpass' });
  expect(res.status).toBe(200);
  expect((await post('send-reset-code', {})).status).toBe(400);
});
