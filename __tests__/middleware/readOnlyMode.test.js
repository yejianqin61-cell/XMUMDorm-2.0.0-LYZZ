/** 只读开关（#204） */
const express = require('express');
const supertest = require('supertest');
const readOnlyMode = require('../../middleware/readOnlyMode');

function app() {
  const a = express();
  a.use('/api', readOnlyMode);
  a.all(/.*/, (req, res) => res.json({ ok: true }));
  return a;
}

describe('readOnlyMode', () => {
  const saved = process.env.READ_ONLY_MODE;
  afterEach(() => {
    if (saved === undefined) delete process.env.READ_ONLY_MODE; else process.env.READ_ONLY_MODE = saved;
  });

  it('未开启时写请求照常', async () => {
    delete process.env.READ_ONLY_MODE;
    expect((await supertest(app()).post('/api/posts')).status).toBe(200);
  });

  it.each(['post', 'put', 'patch', 'delete'])('开启后 %s 被拒', async (method) => {
    process.env.READ_ONLY_MODE = '1';
    const res = await supertest(app())[method]('/api/posts/1');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('READ_ONLY_MODE');
  });

  it('开启后读请求与登录放行，其他 auth 写请求仍拒', async () => {
    process.env.READ_ONLY_MODE = '1';
    expect((await supertest(app()).get('/api/posts')).status).toBe(200);
    expect((await supertest(app()).post('/api/auth/login')).status).toBe(200);
    expect((await supertest(app()).post('/api/auth/register')).status).toBe(503);
  });
});
