/** 注册第 1 步只核对验证码（#161）：不消耗；错 5 次作废；失败带 `code`。 */
const express = require('express');
const supertest = require('supertest');
const bcrypt = require('bcryptjs');

jest.mock('../../database', () => ({ query: jest.fn() }));
const { query } = require('../../database');
const authRoutes = require('../../routes/auth');

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);
const call = (verification_code, email = 'A@XMU.edu.my') =>
  supertest(app).post('/api/auth/verify-code').send({ email, verification_code });

let row;
let taken;
let nextId = 1;
beforeEach(() => {
  row = { id: nextId++, code_hash: bcrypt.hashSync('123456', 4), expires_at: new Date(Date.now() + 60000), used_at: null };
  taken = false;
  query.mockReset().mockImplementation(async (sql) => {
    if (sql.includes('FROM users')) return taken ? [{ id: 9 }] : [];
    if (sql.startsWith('UPDATE email_verification_codes')) { row.used_at = new Date(); return {}; }
    return [row];
  });
});

it('正确 → 200，不消耗验证码；邮箱按小写查', async () => {
  expect((await call('123456')).status).toBe(200);
  expect(row.used_at).toBeNull();
  expect(query.mock.calls[0][1]).toEqual(['a@xmu.edu.my']);
});

it('错误 → 400 CODE_WRONG', async () => {
  const res = await call('000000');
  expect([res.status, res.body.code]).toEqual([400, 'CODE_WRONG']);
});

it('连错 5 次作废，再给正确的也不行', async () => {
  for (let i = 0; i < 4; i++) expect((await call('000000')).body.code).toBe('CODE_WRONG');
  expect((await call('000000')).body.code).toBe('CODE_LOCKED');
  const res = await call('123456');
  expect([res.status, res.body.code]).toEqual([400, 'CODE_USED']);
});

it('过期 → CODE_EXPIRED', async () => {
  row.expires_at = new Date(Date.now() - 1);
  expect((await call('123456')).body.code).toBe('CODE_EXPIRED');
});

it('邮箱已注册 → EMAIL_TAKEN；非校内邮箱 → EMAIL_DOMAIN；缺参数 → 400', async () => {
  taken = true;
  expect((await call('123456')).body.code).toBe('EMAIL_TAKEN');
  expect((await call('123456', 'a@qq.com')).body.code).toBe('EMAIL_DOMAIN');
  expect((await call('')).status).toBe(400);
});

it('数据库出错 → 500', async () => {
  query.mockRejectedValue(new Error('boom'));
  expect((await call('123456')).status).toBe(500);
});
