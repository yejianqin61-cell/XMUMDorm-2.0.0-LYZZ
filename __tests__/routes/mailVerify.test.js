/** 「收不到验证码」备用验证：学生用学校邮箱把代码发给我们。重点是冒充的邮件一律不认。 */
const express = require('express');
const supertest = require('supertest');

jest.mock('../../database', () => ({ query: jest.fn() }));
const { query } = require('../../database');
const { createMailVerifyRouter, createMailVerifyInbound } = require('../../routes/mailVerify');
const { signedMail, resolver, attacker } = require('../helpers/signedMail');

const app = express();
app.use(express.json());
app.use('/api/mail-verify', createMailVerifyRouter());
app.use('/api/inbound/mail-verify', createMailVerifyInbound({ resolver }));
const post = (path, body) => supertest(app).post(`/api/mail-verify/${path}`).send(body);
const deliver = (raw, secret = 's3cret') => supertest(app).post('/api/inbound/mail-verify')
  .set('content-type', 'message/rfc822').set('x-mail-secret', secret).send(raw);

let rows;
let registered;
let today;
beforeEach(() => {
  process.env.SCHOOL_MAIL_SECRET = 's3cret';
  process.env.MAIL_VERIFY_ADDRESS = 'verify@example.com';
  rows = []; registered = false; today = 0;
  query.mockReset().mockImplementation(async (sql, p) => {
    if (sql.includes('FROM users')) return registered ? [{ id: 1 }] : [];
    if (sql.includes('COUNT(*)')) return [{ cnt: today }];
    if (sql.startsWith('INSERT')) { rows.push({ email: p[0], scene: p[1], hash: p[2], used_at: null, expired: 0 }); return {}; }
    if (sql.startsWith('UPDATE')) {
      const hit = rows.filter((r) => r.email === p[0] && r.hash === p[1] && r.scene.startsWith('mail_') && !r.used_at && !r.expired);
      hit.forEach((r) => { r.used_at = new Date(); });
      return { affectedRows: hit.length };
    }
    return rows.filter((r) => r.email === p[0] && r.scene === p[1] && r.hash === p[2]);
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.SCHOOL_MAIL_SECRET;
  delete process.env.MAIL_VERIFY_ADDRESS;
});

const begin = async (scene = 'register') => (await post('start', { email: 'CST2509054', scene })).body.data;
const status = async (token, scene = 'register') => (await post('status', { email: 'CST2509054', scene, token })).body;

it('学校邮箱发来代码 → 拿到普通验证码', async () => {
  const { token, address, email } = await begin();
  expect([address, email]).toEqual(['verify@example.com', 'cst2509054@xmu.edu.my']);
  expect(token).toMatch(/^DORM-[A-HJKMNP-Z2-9]{8}$/);
  expect(JSON.stringify(rows)).not.toContain(token); // 库里只存哈希
  expect((await status(token)).data).toEqual({ verified: false });
  const res = await deliver(await signedMail({ subject: ` ${token.toLowerCase()} ` }));
  expect([res.status, res.body.data.result]).toEqual([200, 'verified']);
  const done = (await status(token)).data;
  expect(done.verified).toBe(true);
  expect(done.verification_code).toMatch(/^\d{6}$/);
  expect(rows.at(-1).scene).toBe('register');
});

it('学校租户的默认签名域名也认；重置密码走自己的场景', async () => {
  registered = true;
  const { token } = await begin('reset_password');
  expect((await deliver(await signedMail({ subject: token, domain: 'xmueducn.onmicrosoft.com' }))).body.data.result).toBe('verified');
  expect((await status(token, 'register')).code).toBe('CODE_EXPIRED');
  expect((await status(token, 'reset_password')).data.verified).toBe(true);
  expect(rows.at(-1).scene).toBe('reset_password');
});

describe('冒充的邮件不认', () => {
  const cases = {
    没有签名: async (t) => `From: cst2509054@xmu.edu.my\r\nSubject: ${t}\r\n\r\n`,
    别的域名签的: (t) => signedMail({ subject: t, domain: 'evil.com', key: attacker }),
    冒用学校域名但密钥不对: (t) => signedMail({ subject: t, key: attacker }),
    签名后改了主题: async (t) => (await signedMail({ subject: 'hello' })).replace('Subject: hello', `Subject: ${t}`),
    签名后多塞一个主题: async (t) => `Subject: ${t}\r\n${await signedMail({ subject: 'hello' })}`,
    签名后多塞一个发件人: async (t) => `From: cst2509054@xmu.edu.my\r\n${await signedMail({ subject: t, from: 'other@xmu.edu.my' })}`,
    主题没被签名: (t) => signedMail({ subject: t, headers: ['From', 'Date'] }),
    骗学生回复的邮件: (t) => signedMail({ subject: `Re: ${t}` }),
    中文回复: (t) => signedMail({ subject: `答复: ${t}` }),
    代码写在正文: (t) => signedMail({ subject: 'hi', body: t }),
    正文只签了一部分: (t) => signedMail({ subject: t, body: 'hello world', maxBodyLength: 2 }),
    别的同学发的: (t) => signedMail({ subject: t, from: 'ait2600001@xmu.edu.my' }),
    校外发件人: (t) => signedMail({ subject: t, from: 'a@gmail.com' }),
    冒充的相似域名: (t) => signedMail({ subject: t, from: 'cst2509054@evilxmu.edu.my' }),
  };
  it.each(Object.keys(cases))('%s', async (name) => {
    const { token } = await begin();
    const res = await deliver(await cases[name](token));
    expect(res.status).toBe(200); // 不回错误，免得给人退信
    expect(res.body.data.result).not.toBe('verified');
    expect((await status(token)).data).toEqual({ verified: false });
  });
});

it('过期的代码不认，并提示重新获取', async () => {
  const { token } = await begin();
  rows[0].expired = 1;
  expect((await deliver(await signedMail({ subject: token }))).body.data.result).toBe('no_match');
  expect((await status(token)).code).toBe('CODE_EXPIRED');
  expect((await status('DORM-AAAAAAAA')).code).toBe('CODE_EXPIRED');
});

it('收信接口要密钥；没配置时 503；空邮件 400', async () => {
  expect((await deliver('x', 'wrong')).status).toBe(401);
  expect((await deliver('')).status).toBe(400);
  delete process.env.SCHOOL_MAIL_SECRET;
  expect((await deliver('x')).status).toBe(503);
});

it('没配收信地址 → 不显示入口，也不能开始', async () => {
  expect((await supertest(app).get('/api/mail-verify')).body.data.enabled).toBe(true);
  delete process.env.MAIL_VERIFY_ADDRESS;
  expect((await supertest(app).get('/api/mail-verify')).body.data.enabled).toBe(false);
  expect((await post('start', { email: 'CST2509054', scene: 'register' })).status).toBe(503);
});

it('开始前的检查：校外邮箱、用途、已注册、未注册、每日次数、数据库出错', async () => {
  const code = async (email, scene) => { const r = await post('start', { email, scene }); return [r.status, r.body.code]; };
  expect(await code('a@qq.com', 'register')).toEqual([400, 'EMAIL_DOMAIN']);
  expect(await code('', 'register')).toEqual([400, 'EMAIL_DOMAIN']);
  expect(await code('CST2509054', 'mail_register')).toEqual([400, 'SCENE']);
  expect(await code('CST2509054', 'reset_password')).toEqual([400, 'EMAIL_UNKNOWN']);
  registered = true;
  expect(await code('CST2509054', 'register')).toEqual([400, 'EMAIL_TAKEN']);
  today = 10;
  expect(await code('CST2509054', 'reset_password')).toEqual([429, 'SEND_LIMIT']);
  query.mockRejectedValue(new Error('down'));
  expect((await post('start', { email: 'CST2509054', scene: 'register' })).status).toBe(500);
});
