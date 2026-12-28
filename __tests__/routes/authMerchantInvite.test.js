/** 商家注册邀请码（#263）：只认环境变量；未配置则关闭；旧的写死值不再有效 */
const express = require('express');
const supertest = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn().mockResolvedValue([]) }));

const authRoutes = require('../../routes/auth');

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/auth', authRoutes);
  return a;
}
const body = (code) => ({ role: 'merchant', username: 'm1', password: '123', invite_code: code });

describe('POST /api/auth/register（商家）', () => {
  const saved = process.env.MERCHANT_INVITE_CODE;
  afterEach(() => {
    if (saved === undefined) delete process.env.MERCHANT_INVITE_CODE; else process.env.MERCHANT_INVITE_CODE = saved;
  });

  it('未配置环境变量 → 503，任何邀请码都不放行（包括旧的写死值）', async () => {
    delete process.env.MERCHANT_INVITE_CODE;
    const res = await supertest(app()).post('/api/auth/register').send(body('yejianqinnb'));
    expect(res.status).toBe(503);
  });

  it('邀请码不对 → 400 邀请码错误', async () => {
    process.env.MERCHANT_INVITE_CODE = 'right-code-123';
    const res = await supertest(app()).post('/api/auth/register').send(body('yejianqinnb'));
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('邀请码错误');
  });

  it('邀请码类型不对 → 400', async () => {
    process.env.MERCHANT_INVITE_CODE = 'right-code-123';
    const res = await supertest(app()).post('/api/auth/register').send(body(['right-code-123']));
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('邀请码错误');
  });

  it('邀请码正确 → 通过邀请码这一关（后续因密码太短才 400，且不是邀请码错误）', async () => {
    process.env.MERCHANT_INVITE_CODE = 'right-code-123';
    const res = await supertest(app()).post('/api/auth/register').send(body('right-code-123'));
    expect(res.status).toBe(400);
    expect(res.body.message).not.toContain('邀请码');
  });
});
