/** #242 苹果推送：载荷、请求头与响应分类（http2 与数据库都是假的）。 */
const http2 = require('http2');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const jwt = require('jsonwebtoken');

jest.mock('../../database', () => ({ query: jest.fn(), pool: { getConnection: jest.fn() } }));
const { query } = require('../../database');
const apns = require('../../services/apns');
const nativePush = require('../../services/nativePush');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const event = (over = {}) => ({
  eventId: 'evt-1', type: 'marketplace_chat', deepLink: 'marketplace_thread', targetId: 37,
  body: { zh: '你有新消息', en: 'You have a new message' }, expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  collapseKey: 'thread_37', badge: 3, notificationId: 81, ...over,
});

let replies;
let requests;
let origins;

beforeEach(() => {
  apns.reset();
  replies = [];
  requests = [];
  origins = [];
  query.mockReset().mockResolvedValue([]);
  jest.spyOn(http2, 'connect').mockImplementation((origin) => {
    origins.push(origin);
    const session = new EventEmitter();
    session.closed = false;
    session.destroyed = false;
    session.unref = () => {};
    session.close = () => { session.closed = true; };
    session.request = (headers) => {
      const stream = new EventEmitter();
      stream.setEncoding = () => {};
      stream.setTimeout = () => {};
      stream.close = () => {};
      stream.end = (payload) => {
        requests.push({ headers, payload: JSON.parse(payload) });
        const reply = replies.shift() || { status: 200 };
        process.nextTick(() => {
          if (reply.error) return stream.emit('error', new Error(reply.error));
          stream.emit('response', { ':status': reply.status });
          if (reply.reason) stream.emit('data', JSON.stringify({ reason: reply.reason }));
          stream.emit('end');
        });
      };
      return stream;
    };
    return session;
  });
  process.env.APNS_AUTH_KEY = privateKey.replace(/\n/g, '\\n');
  process.env.APNS_KEY_ID = 'KEYID12345';
  process.env.APNS_TEAM_ID = 'TEAMID1234';
});

afterEach(() => {
  jest.restoreAllMocks();
  for (const name of ['APNS_AUTH_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_BUNDLE_ID', 'APNS_SANDBOX']) delete process.env[name];
});

const send = (over) => apns.send(apns.config(), apns.buildMessage({ token: 'aabb', bindingId: 'bind', locale: 'zh-CN' }, event(over)));

describe('配置', () => {
  it('缺任何一项就当未配置', () => {
    delete process.env.APNS_TEAM_ID;
    expect(apns.config()).toBeNull();
  });
  it('默认正式环境与本应用的 bundle id', () => {
    expect(apns.config()).toMatchObject({ origin: 'https://api.push.apple.com', topic: 'com.xmumdorm.app' });
    process.env.APNS_SANDBOX = '1';
    expect(apns.config().origin).toBe('https://api.sandbox.push.apple.com');
  });
});

describe('请求', () => {
  it('文本放 aps.alert，数据放 body（客户端从这里读），不含多余字段', async () => {
    await expect(send()).resolves.toBe('sent');
    const [{ headers, payload }] = requests;
    expect(origins).toEqual(['https://api.push.apple.com']);
    expect(headers).toMatchObject({
      ':method': 'POST', ':path': '/3/device/aabb', 'apns-topic': 'com.xmumdorm.app',
      'apns-push-type': 'alert', 'apns-priority': '10', 'apns-collapse-id': 'thread_37',
    });
    expect(Number(headers['apns-expiration'])).toBeGreaterThan(Date.now() / 1000);
    expect(payload.aps).toEqual({ alert: { title: 'XMUMDorm', body: '你有新消息' }, sound: 'default', badge: 3 });
    expect(payload.body).toMatchObject({ v: '1', binding_id: 'bind', target_id: '37', notification_id: '81' });
  });

  it('用 ES256 签名，带 Key ID 与 Team ID；50 分钟内复用同一个凭证', async () => {
    await send();
    await send();
    const tokens = requests.map((r) => r.headers.authorization.replace('bearer ', ''));
    expect(tokens[1]).toBe(tokens[0]);
    const decoded = jwt.verify(tokens[0], publicKey, { algorithms: ['ES256'], complete: true });
    expect(decoded.header.kid).toBe('KEYID12345');
    expect(decoded.payload.iss).toBe('TEAMID1234');
    expect(origins).toHaveLength(1);
  });

  it.each([
    [{ status: 410, reason: 'Unregistered' }, 'invalid'],
    [{ status: 400, reason: 'BadDeviceToken' }, 'dropped'],
    [{ status: 403, reason: 'InvalidProviderToken' }, 'dropped'],
    [{ status: 403, reason: 'ExpiredProviderToken' }, 'retry'],
    [{ status: 429, reason: 'TooManyRequests' }, 'retry'],
    [{ status: 503 }, 'retry'],
    [{ error: 'socket' }, 'retry'],
  ])('%j → %s', async (reply, outcome) => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    replies.push(reply);
    await expect(send()).resolves.toBe(outcome);
  });

  it('私钥填错不抛错，丢弃这条', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.APNS_AUTH_KEY = 'not-a-key';
    await expect(send()).resolves.toBe('dropped');
    expect(requests).toHaveLength(0);
  });
});

describe('经由 sendToUser', () => {
  const devices = (platform) => {
    query.mockImplementation(async (sql, params) => {
      if (sql.includes('SELECT installation_id FROM push_devices')) {
        return params.includes(platform) ? [{ installation_id: 'install-0001' }] : [];
      }
      if (sql.includes('SELECT installation_id, platform')) {
        return [{ installation_id: 'install-0001', platform, token_enc: nativePush.encryptToken('aabb'), token_hash: 'h', binding_id: 'bind', locale: 'en' }];
      }
      return [];
    });
  };

  it('只配了苹果推送也能发给 iOS 设备', async () => {
    devices('ios');
    await expect(nativePush.sendToUser(1, event())).resolves.toEqual({ sent: 1 });
    expect(requests[0].payload.aps.alert.body).toBe('You have a new message');
  });

  it('410 只停用这一版令牌', async () => {
    devices('ios');
    replies.push({ status: 410, reason: 'Unregistered' });
    await expect(nativePush.sendToUser(1, event())).resolves.toEqual({ sent: 0 });
    const revoke = query.mock.calls.find(([sql]) => sql.includes('token_enc = NULL'));
    expect(revoke[1]).toEqual(['install-0001', 'h']);
  });

  it('没配苹果推送时不碰 iOS 设备', async () => {
    delete process.env.APNS_AUTH_KEY;
    devices('ios');
    await expect(nativePush.sendToUser(1, event())).resolves.toEqual({ sent: 0, skipped: 'unconfigured' });
    expect(requests).toHaveLength(0);
  });
});
