/** 验证码防刷：编造的邮箱、同一 IP 大量请求、全站总量，都要拦住；正常学号不受影响。 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const express = require('express');
const supertest = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/email', () => ({ sendVerificationEmail: jest.fn() }));
jest.mock('../../services/captcha', () => ({ checkCaptcha: jest.fn() }));
jest.mock('../../services/auditLog', () => ({ logAudit: jest.fn() }));

let app;
let query;
let sendVerificationEmail;
let checkCaptcha;
let hourly;
let daily;
let warn;
beforeEach(() => {
  jest.resetModules(); // 每个用例一份新的 IP 计数
  ({ query } = require('../../database'));
  ({ sendVerificationEmail } = require('../../services/email'));
  sendVerificationEmail.mockReset().mockResolvedValue(true);
  ({ checkCaptcha } = require('../../services/captcha'));
  checkCaptcha.mockReset().mockResolvedValue('ok');
  hourly = 0;
  daily = 0;
  query.mockReset().mockImplementation(async (sql) => {
    if (sql.includes('INTERVAL 1 HOUR')) return [{ hour_total: hourly, day_total: daily }];
    if (sql.includes('COUNT(*)')) return [{ cnt: 0 }];
    if (sql.includes('FROM users')) return [{ id: 1 }];
    return sql.startsWith('SELECT') ? [] : { insertId: 1 };
  });
  app = express();
  app.use(express.json());
  app.use('/api/auth', require('../../routes/auth'));
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.SCHOOL_MAIL_SECRET;
  delete process.env.MAIL_VERIFY_ADDRESS;
});
const send = (email, path = 'send-verification-code') => supertest(app).post(`/api/auth/${path}`).set('user-agent', 'bot/1').send({ email });
const student = (i) => `cst${String(2600000 + i)}`;

it('编造的邮箱不发信、不写库，并留下来源', async () => {
  for (const email of ['noreplyqmbfttuz4agy@xmu.edu.my', 'notanemail', 'abc123', 'cst26000011']) {
    const res = await send(email);
    expect([res.status, res.body.code]).toEqual([400, 'EMAIL_FORMAT']);
  }
  expect(sendVerificationEmail).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
  const line = warn.mock.calls[0][1];
  expect(JSON.parse(line)).toMatchObject({ result: 'format', email: 'nor***', ua: 'bot/1' });
  expect(line).not.toContain('qmbfttuz4agy');
});

it('无效请求再多，也不占同一 IP 下正常同学的次数', async () => {
  for (let i = 0; i < 30; i += 1) await send('noreplyqmbfttuz4agy');
  expect((await send('CST2509054')).status).toBe(200);
});

it('同一 IP 换着学号刷：第 21 次起拦住，重置密码共用次数', async () => {
  for (let i = 0; i < 20; i += 1) expect((await send(student(i))).status).toBe(200);
  const res = await send(student(99));
  expect([res.status, res.body.code]).toEqual([429, 'SEND_TOO_OFTEN']);
  expect((await send('CST2509054', 'send-reset-code')).status).toBe(429);
  expect(sendVerificationEmail).toHaveBeenCalledTimes(20);
});

it.each(['send-verification-code', 'send-reset-code'])('全站一小时到上限就停发：%s', async (path) => {
  hourly = 39;
  expect((await send('CST2509054', path)).status).toBe(200);
  hourly = 40;
  const res = await send('CST2509055', path);
  expect([res.status, res.body.code]).toEqual([503, 'SEND_BUSY']);
  expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
});

it.each(['send-verification-code', 'send-reset-code'])('全站一天到上限就停发，给告警邮件留额度：%s', async (path) => {
  daily = 84;
  expect((await send('CST2509054', path)).status).toBe(200);
  daily = 85;
  process.env.SCHOOL_MAIL_SECRET = 'k';
  process.env.MAIL_VERIFY_ADDRESS = 'verify@example.com';
  const res = await send('CST2509055', path);
  expect([res.status, res.body.code]).toEqual([503, 'SEND_BUSY']);
  expect(res.body.message).toContain('收不到验证码');
  expect(JSON.parse(warn.mock.calls.at(-1)[1]).result).toBe('daily_limit');
  expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
});

it('没有任何发码记录时（合计是 NULL）照常发', async () => {
  hourly = null;
  daily = null;
  expect((await send('CST2509054')).status).toBe(200);
});

it.each(['send-verification-code', 'send-reset-code'])('发信额度用光时指向备用验证：%s', async (path) => {
  sendVerificationEmail.mockRejectedValue(new Error('daily quota'));
  expect((await send('CST2509054', path)).body.message).toBe('验证码暂时发不出去，请稍后再试');
  process.env.SCHOOL_MAIL_SECRET = 'k';
  process.env.MAIL_VERIFY_ADDRESS = 'verify@example.com';
  const res = await send('CST2509054', path);
  expect([res.status, res.body.code]).toEqual([503, 'SEND_BUSY']);
  expect(res.body.message).toContain('用学校邮箱发信验证');
  expect((await send('teacher.name', 'send-verification-code')).body.message).toContain('用学校邮箱发信验证');
});

it('数据库出错回 500，不发信', async () => {
  query.mockRejectedValue(new Error('down'));
  expect((await send('CST2509054')).status).toBe(500);
  expect(sendVerificationEmail).not.toHaveBeenCalled();
});

it.each(['send-verification-code', 'send-reset-code'])('人机验证没过不发信、不查库：%s', async (path) => {
  checkCaptcha.mockResolvedValue('failed');
  const res = await supertest(app).post(`/api/auth/${path}`).send({ email: 'CST2509054', captcha_token: 'bad' });
  expect([res.status, res.body.code]).toEqual([400, 'CAPTCHA']);
  expect(checkCaptcha).toHaveBeenCalledWith('bad');
  checkCaptcha.mockResolvedValue('unavailable');
  expect((await send('CST2509054', path)).body.code).toBe('SEND_BUSY');
  expect(query).not.toHaveBeenCalled();
  expect(sendVerificationEmail).not.toHaveBeenCalled();
});
