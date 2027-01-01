/** 攻击告警邮件：到量才发、不刷屏、不耗光发信额度，发信出错也不影响请求。 */
const express = require('express');
const request = require('supertest');
const { KINDS, COOLDOWN_MS, RETRY_MS, DAILY_MAX, createAttackAlert, createFloodWatch } = require('../../services/attackAlert');

let time;
let send;
let record;
const flush = () => new Promise((resolve) => setImmediate(resolve));
const burst = (kind, n = KINDS[kind].limit, ip = '203.0.113.9') => { for (let i = 0; i < n; i += 1) record(kind, ip); };
const make = (options) => createAttackAlert({ now: () => time, to: () => 'owner@example.test', send, ...options });

beforeEach(() => {
  time = Date.parse('2027-01-01T15:00:00Z');
  send = jest.fn().mockResolvedValue({});
  record = make();
  for (const m of ['warn', 'error']) jest.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it.each(Object.keys(KINDS))('%s：差一次不发，到量就发一封', async (kind) => {
  burst(kind, KINDS[kind].limit - 1);
  await flush();
  expect(send).not.toHaveBeenCalled();
  record(kind, '198.51.100.7');
  await flush();
  expect(send).toHaveBeenCalledTimes(1);
  const [to, subject, html, text] = send.mock.calls[0];
  expect(to).toBe('owner@example.test');
  expect(subject).toContain(KINDS[kind].title);
  expect(text).toContain(`次数：${KINDS[kind].limit}，来自 2 个 IP`);
  expect(text).toContain('主要 IP：203.0.113.9');
  expect(text).toContain('23:00:00');
  expect(html).toContain('203.0.113.9');
});

it('零星失败隔着时间不会累计成告警', async () => {
  for (let i = 0; i < 200; i += 1) { record('login', '203.0.113.9'); time += 5000; }
  await flush();
  expect(send).not.toHaveBeenCalled();
});

it('冷却期内不重发，之后还在攻击就再发，并带上期间的次数', async () => {
  burst('login');
  time += 60 * 1000;
  burst('login', 500);
  await flush();
  expect(send).toHaveBeenCalledTimes(1);
  time += COOLDOWN_MS - 60 * 1000 - 1;
  burst('login', 29);
  time += 1;
  record('login', '203.0.113.9');
  await flush();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][3]).toContain('次数：530');
});

it('不同攻击各发各的', async () => {
  burst('login');
  burst('code');
  await flush();
  expect(send).toHaveBeenCalledTimes(2);
});

it('每天有总数上限，第二天恢复', async () => {
  for (let i = 0; i < DAILY_MAX + 5; i += 1) { burst('login'); time += COOLDOWN_MS; }
  await flush();
  expect(send).toHaveBeenCalledTimes(DAILY_MAX);
  time += 24 * 60 * 60 * 1000;
  burst('login');
  await flush();
  expect(send).toHaveBeenCalledTimes(DAILY_MAX + 1);
});

it('发信失败不抛错，过几分钟会再试', async () => {
  send.mockRejectedValueOnce(new Error('down'));
  burst('login');
  await flush();
  time += RETRY_MS;
  burst('login');
  await flush();
  expect(send).toHaveBeenCalledTimes(2);
});

it('没配收件邮箱不发；IP 里的怪字符不会进邮件', async () => {
  record = make({ to: () => '' });
  burst('login');
  await flush();
  expect(send).not.toHaveBeenCalled();
  record = make();
  burst('login', 30, '<b>1.2.3.4</b>');
  await flush();
  expect(send.mock.calls[0][2]).not.toContain('<b>');
});

it('只统计被限流的请求', async () => {
  const note = jest.fn();
  const app = express();
  app.use(createFloodWatch(note));
  app.get('/:code', (req, res) => res.status(Number(req.params.code)).end());
  for (const code of [200, 403, 404]) await request(app).get(`/${code}`);
  expect(note).not.toHaveBeenCalled();
  await request(app).get('/429');
  expect(note).toHaveBeenCalledWith('flood', expect.any(String));
});

it('登录失败和发码被拒会接到告警，且带上 IP', () => {
  jest.isolateModules(() => {
    const spy = jest.fn();
    jest.doMock('../../services/attackAlert', () => ({ record: spy }));
    jest.doMock('../../database', () => ({ query: jest.fn() }));
    require('../../services/loginGuard').createLoginGuard().fail('amy', '203.0.113.9');
    const req = { ip: '198.51.100.7', get: () => '' };
    const guard = require('../../services/codeSendGuard');
    guard.logSend(req, 'sent', 'a');
    guard.logSend(req, 'captcha', 'a');
    expect(spy.mock.calls).toEqual([['login', '203.0.113.9'], ['code', '198.51.100.7']]);
  });
});
