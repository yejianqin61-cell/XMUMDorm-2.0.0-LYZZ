/** 登录防猜密码：平时不打扰；账号连错或全站大量失败时，核对密码之前先要人机验证。 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
const express = require('express');
const supertest = require('supertest');
const bcrypt = require('bcryptjs');

jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/auditLog', () => ({ logAudit: jest.fn() }));
jest.mock('../../services/expService', () => ({ grantExp: jest.fn().mockResolvedValue(null), attachExp: (body) => body }));
jest.mock('../../services/captcha', () => ({ checkCaptcha: jest.fn(), captchaSiteKey: jest.fn() }));

const hash = bcrypt.hashSync('right-pass', 4);
const CLIENT = { captcha: null, query: null, app: null };
beforeEach(() => {
  jest.resetModules();
  CLIENT.query = require('../../database').query;
  CLIENT.query.mockReset().mockImplementation(async (sql, params) => (
    sql.includes('FROM users') && /^(amy|cst2609022@xmu\.edu\.my)$/.test(params[0])
      ? [{ id: 7, username: 'amy', email: 'cst2609022@xmu.edu.my', role: 'student', status: 'active', password_hash: hash }] : []));
  CLIENT.captcha = require('../../services/captcha');
  CLIENT.captcha.captchaSiteKey.mockReset().mockReturnValue('site');
  CLIENT.captcha.checkCaptcha.mockReset().mockImplementation(async (token) => (token === 'good' ? 'ok' : 'failed'));
  CLIENT.app = express();
  CLIENT.app.use(express.json());
  CLIENT.app.use('/api/auth', require('../../routes/auth'));
  for (const m of ['warn', 'error', 'log']) jest.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const login = (body) => supertest(CLIENT.app).post('/api/auth/login').send(body);
const wrong = (username = 'amy') => login({ username, password: 'nope' });
const userLookups = () => CLIENT.query.mock.calls.filter(([sql]) => sql.includes('FROM users')).length;

describe('登录', () => {
  it('平时登录不用验证', async () => {
    const res = await login({ username: 'amy', password: 'right-pass' });
    expect(res.status).toBe(200);
    expect(CLIENT.captcha.checkCaptcha).not.toHaveBeenCalled();
  });

  it('同一账号错 5 次后要验证，且不再查库核对密码；通过后能登录并清零', async () => {
    for (let i = 0; i < 5; i += 1) expect((await wrong()).status).toBe(401);
    const before = userLookups();
    const blocked = await login({ username: 'amy', password: 'right-pass' });
    expect(blocked.status).toBe(400);
    expect(blocked.body.code).toBe('CAPTCHA');
    expect(userLookups()).toBe(before);
    expect((await login({ username: 'amy', password: 'right-pass', captcha_token: 'good' })).status).toBe(200);
    expect((await login({ username: 'amy', password: 'right-pass' })).status).toBe(200);
  });

  it('学号和完整邮箱算同一个账号；别的账号不受影响', async () => {
    for (let i = 0; i < 5; i += 1) await login(i % 2 ? { username: 'CST2609022', password: 'x' } : { email: 'cst2609022@xmu.edu.my', password: 'x' });
    expect((await wrong('cst2609022')).body.code).toBe('CAPTCHA');
    expect((await login({ username: 'amy', password: 'right-pass' })).status).toBe(200);
  });

  it('换着账号猜：全站一分钟失败 30 次后，所有登录都要验证', async () => {
    for (let i = 0; i < 30; i += 1) expect((await wrong(`u${i}`)).status).toBe(401);
    expect((await login({ username: 'amy', password: 'right-pass' })).body.code).toBe('CAPTCHA');
    expect((await login({ username: 'amy', password: 'right-pass', captcha_token: 'good' })).status).toBe(200);
  });

  it('恢复账号接口也挡，不能绕过去猜', async () => {
    const restore = () => supertest(CLIENT.app).post('/api/auth/restore-account').send({ username: 'amy', password: 'nope' });
    for (let i = 0; i < 5; i += 1) expect((await restore()).status).toBe(401);
    expect((await restore()).body.code).toBe('CAPTCHA');
  });

  it('核对不了时回 503，不放行', async () => {
    for (let i = 0; i < 5; i += 1) await wrong();
    CLIENT.captcha.checkCaptcha.mockResolvedValue('unavailable');
    expect((await login({ username: 'amy', password: 'right-pass', captcha_token: 'good' })).status).toBe(503);
  });

  it('没配人机验证：不启用', async () => {
    CLIENT.captcha.captchaSiteKey.mockReturnValue('');
    for (let i = 0; i < 7; i += 1) expect((await wrong()).status).toBe(401);
  });
});

describe('时间窗口', () => {
  const setup = () => {
    const { createLoginGuard } = require('../../services/loginGuard');
    let t = 0;
    const guard = createLoginGuard({ now: () => t });
    const res = { status: () => res, json: () => res };
    return { guard, tick: (ms) => { t += ms; }, pass: (id) => guard.pass({ body: {} }, res, id) };
  };

  it('账号 15 分钟后自动解除', async () => {
    const { guard, tick, pass } = setup();
    for (let i = 0; i < 5; i += 1) guard.fail('amy');
    expect(await pass('amy')).toBe(false);
    tick(15 * 60 * 1000);
    expect(await pass('amy')).toBe(true);
  });

  it('攻击没停就一直保持，停了 15 分钟后解除', async () => {
    const { guard, tick, pass } = setup();
    for (let i = 0; i < 30; i += 1) guard.fail(`u${i}`);
    tick(14 * 60 * 1000);
    for (let i = 0; i < 30; i += 1) expect(await pass(`v${i}`)).toBe(false);
    tick(14 * 60 * 1000);
    expect(await pass('bob')).toBe(false);
    tick(15 * 60 * 1000);
    expect(await pass('bob')).toBe(true);
  });

  it('分散的零星输错不触发', async () => {
    const { guard, tick, pass } = setup();
    for (let i = 0; i < 100; i += 1) { guard.fail(`u${i}`); tick(3000); }
    expect(await pass('bob')).toBe(true);
  });
});
