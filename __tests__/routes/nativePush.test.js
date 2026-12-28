/** #223 原生推送：绑定端点的版本语义、载荷与 FCM 发送（网络与数据库都是假的）。 */
const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
const { query, pool } = require('../../database');
const nativePush = require('../../services/nativePush');
const { getJwtSecret } = require('../../utils/jwtSecret');

const app = express();
app.use(express.json());
app.use('/api/push', require('../../routes/push'));

const auth = () => ({ Authorization: `Bearer ${jwt.sign({ id: 1, role: 'student' }, getJwtSecret())}` });
const ID = 'install-0001';
const body = { platform: 'android', device_token: 'tok-secret', app_version: '1.0.0', locale: 'zh-CN', revision: 2 };
const conn = { beginTransaction: jest.fn(), commit: jest.fn(), rollback: jest.fn(), release: jest.fn(), execute: jest.fn() };
let device;

beforeEach(() => {
  device = undefined;
  query.mockReset().mockImplementation(async (sql) => (sql.startsWith('SELECT status') ? [{ status: 'active' }] : []));
  conn.rollback.mockReset();
  conn.execute.mockReset().mockImplementation(async (sql) => [sql.startsWith('SELECT') ? (device ? [device] : []) : {}]);
  pool.getConnection.mockReset().mockResolvedValue(conn);
});

const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const stored = (over = {}) => ({
  user_id: 1, platform: 'android', token_hash: tokenHash('tok-secret'), binding_id: 'b'.repeat(32),
  app_version: '1.0.0', locale: 'zh-CN', revision: 2, revoked_at: null, ...over,
});
const put = (payload = body, id = ID) => request(app).put(`/api/push/devices/${id}`).set(auth()).send(payload);
const writes = () => conn.execute.mock.calls.filter(([sql]) => !sql.startsWith('SELECT'));

describe('PUT /api/push/devices/:installation_id', () => {
  it('200 返回 binding_id 与 revision；库里不存明文令牌', async () => {
    const res = await put();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ binding_id: expect.stringMatching(/^[0-9a-f]{32}$/), revision: 2 });
    expect(JSON.stringify(writes())).not.toContain('tok-secret');
    expect(JSON.stringify(res.body)).not.toContain('tok-secret');
  });
  it('同版本同参数重放：binding_id 不变', async () => {
    device = stored();
    expect((await put()).body.data.binding_id).toBe(device.binding_id);
  });
  it('旧版本、同版本异参都是 409 且不写库', async () => {
    device = stored();
    expect((await put({ ...body, revision: 1 })).status).toBe(409);
    expect((await put({ ...body, device_token: 'other' })).status).toBe(409);
    expect(writes()).toHaveLength(0);
  });
  it('换账号后换发新的 binding_id', async () => {
    device = stored({ user_id: 9 });
    const res = await put({ ...body, revision: 3 });
    expect(res.body.data.binding_id).not.toBe(device.binding_id);
  });
  it('401 / 400 / 500', async () => {
    expect((await request(app).put(`/api/push/devices/${ID}`).send(body)).status).toBe(401);
    expect((await put({ ...body, platform: 'web' })).status).toBe(400);
    expect((await put({ ...body, revision: 0 })).status).toBe(400);
    expect((await put(body, 'x')).status).toBe(400);
    conn.execute.mockRejectedValueOnce(new Error('down'));
    expect((await put()).status).toBe(500);
    expect(conn.rollback).toHaveBeenCalled();
  });
});

describe('DELETE /api/push/devices/:installation_id', () => {
  const del = (revision) => request(app).delete(`/api/push/devices/${ID}?revision=${revision}`).set(auth());
  it('204：撤销本人绑定', async () => {
    device = stored();
    expect((await del(3)).status).toBe(204);
    expect(writes()[0][0]).toContain('revoked_at = NOW()');
  });
  it('没有绑定也是 204，并记下版本号', async () => {
    expect((await del(3)).status).toBe(204);
    expect(writes()[0][0]).toContain('INSERT INTO push_devices');
  });
  it('别人的安装 204 但不改；旧版本 409；401；400', async () => {
    device = stored({ user_id: 9 });
    expect((await del(3)).status).toBe(204);
    expect(writes()).toHaveLength(0);
    device = stored();
    expect((await del(1)).status).toBe(409);
    expect((await request(app).delete(`/api/push/devices/${ID}?revision=3`)).status).toBe(401);
    expect((await del('abc')).status).toBe(400);
  });
});

describe('发送', () => {
  const event = () => ({
    eventId: 'evt-1', type: 'marketplace_chat', deepLink: 'marketplace_thread', targetId: 37,
    body: { zh: '你有新消息', en: 'You have a new message' }, expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    collapseKey: 'thread_37', badge: 3,
  });
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const devices = () => {
    query.mockImplementation(async (sql) => {
      if (sql.includes('SELECT installation_id FROM push_devices')) return [{ installation_id: ID }];
      if (sql.includes('SELECT installation_id, platform')) {
        return [{ installation_id: ID, platform: 'android', token_enc: nativePush.encryptToken('tok-secret'), token_hash: 'h', binding_id: 'bind', locale: 'en' }];
      }
      return [];
    });
  };
  const reply = (status, json) => ({ ok: status < 300, status, json: async () => json });
  afterEach(() => {
    delete process.env.FCM_SERVICE_ACCOUNT_JSON;
    delete global.fetch;
  });

  it('未配置时不发、不抛', async () => {
    await expect(nativePush.sendToUser(1, event())).resolves.toEqual({ sent: 0, skipped: 'unconfigured' });
  });

  it('载荷字段全是字符串，按语言取固定模板', () => {
    const message = nativePush.buildFcmMessage({ token: 't', bindingId: 'bind', locale: 'zh-CN' }, event());
    expect(message.notification).toEqual({ title: 'XMUMDorm', body: '你有新消息' });
    expect(Object.values(message.data).every((v) => typeof v === 'string')).toBe(true);
    expect(message.data).toMatchObject({ v: '1', binding_id: 'bind', target_id: '37' });
    expect(message.android).toMatchObject({ collapse_key: 'thread_37', notification: { channel_id: 'messages', notification_count: 3 } });
  });

  it('发送成功；永久失效时只停用这一版令牌', async () => {
    process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'p', client_email: 'a@b.c', private_key: privateKey });
    devices();
    global.fetch = jest.fn()
      .mockResolvedValueOnce(reply(200, { access_token: 'at', expires_in: 3600 }))
      .mockResolvedValueOnce(reply(200, {}))
      .mockResolvedValueOnce(reply(404, { error: { details: [{ errorCode: 'UNREGISTERED' }] } }));
    await expect(nativePush.sendToUser(1, event())).resolves.toEqual({ sent: 1 });
    await expect(nativePush.sendToUser(1, event())).resolves.toEqual({ sent: 0 });
    const revoke = query.mock.calls.find(([sql]) => sql.includes('token_enc = NULL'));
    expect(revoke[1]).toEqual([ID, 'h']);
  });

  it('过期事件不发', async () => {
    process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'p', client_email: 'a@b.c', private_key: privateKey });
    devices();
    global.fetch = jest.fn();
    await nativePush.sendToUser(1, { ...event(), expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
