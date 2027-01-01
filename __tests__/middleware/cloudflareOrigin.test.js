/** Cloudflare 防护层：密钥对才信它传的 IP；开 CF_ONLY 后挡住直连，但不误伤回调和收信。 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { createCloudflareOrigin } = require('../../middleware/cloudflareOrigin');
const { createIpBlock, createStaticLimiter } = require('../../middleware/trafficGuard');

const SECRET = 'test-origin-secret';
const USER = '198.51.100.7';
const CHAIN = '198.51.100.99, 172.64.0.1, 152.233.12.242'; // 用户, Cloudflare, Railway

function makeApp({ secret = SECRET, only = false, blocked = '', limit = 100 } = {}) {
  const app = express();
  app.set('trust proxy', 2);
  app.use(createCloudflareOrigin({ secret, only }));
  app.use(createIpBlock(blocked));
  app.use(createStaticLimiter(limit));
  app.use((req, res) => res.json({ ip: req.ip }));
  return app;
}
const viaCf = (app, url, ip = USER, secret = SECRET) => request(app).get(url)
  .set('X-Forwarded-For', CHAIN).set('X-Origin-Secret', secret).set('CF-Connecting-IP', ip);

describe('cloudflareOrigin', () => {
  it('密钥对：用 Cloudflare 传来的用户 IP，IPv6 也行', async () => {
    expect((await viaCf(makeApp(), '/')).body.ip).toBe(USER);
    expect((await viaCf(makeApp(), '/', '2001:db8::1')).body.ip).toBe('2001:db8::1');
  });

  it('密钥不对、没配密钥、IP 不合法：都不认传来的 IP', async () => {
    expect((await viaCf(makeApp(), '/', USER, 'wrong')).body.ip).toBe('172.64.0.1');
    expect((await viaCf(makeApp({ secret: '' }), '/', USER, '')).body.ip).toBe('172.64.0.1');
    expect((await viaCf(makeApp(), '/', 'abc')).body.ip).toBe('172.64.0.1');
  });

  it('封禁和限流按用户 IP 算，不会把同学一起拦掉', async () => {
    const bad = '203.0.113.9';
    const blocked = makeApp({ blocked: bad });
    expect((await viaCf(blocked, '/api/posts', bad)).status).toBe(403);
    expect((await viaCf(blocked, '/api/posts')).status).toBe(200);
    const limited = makeApp({ limit: 1 });
    await viaCf(limited, '/a.png', bad);
    expect((await viaCf(limited, '/a.png', bad)).status).toBe(429);
    expect((await viaCf(limited, '/a.png')).status).toBe(200);
  });

  it('健康检查能看出密钥对不对', async () => {
    expect((await viaCf(makeApp(), '/health')).headers['x-origin-verified']).toBe('1');
    expect((await viaCf(makeApp(), '/health', USER, 'wrong')).headers['x-origin-verified']).toBeUndefined();
    expect((await viaCf(makeApp(), '/api/posts')).headers['x-origin-verified']).toBeUndefined();
  });

  it('没开 CF_ONLY 时直连照常可用', async () => {
    expect((await request(makeApp()).get('/api/posts')).status).toBe(200);
  });

  it('开了 CF_ONLY：直连和密钥错误都 403，经 Cloudflare 的正常', async () => {
    const app = makeApp({ only: true });
    expect((await request(app).get('/api/posts')).status).toBe(403);
    expect((await request(app).get('/products/default.png')).status).toBe(403);
    expect((await viaCf(app, '/api/posts', USER, 'wrong')).status).toBe(403);
    expect((await viaCf(app, '/api/posts')).status).toBe(200);
  });

  it.each(['/health', '/api/inbound/mail-verify', '/api/md-pay/codepay/notify', '/api/md-pay/dodo/webhook', '/internal/campus-agent/personal/clock'])(
    '开了 CF_ONLY 也放行 %s', async (url) => {
      expect((await request(makeApp({ only: true })).get(url)).status).toBe(200);
    });

  it('放行名单不能靠拼路径绕过', async () => {
    const app = makeApp({ only: true });
    for (const url of ['/healthz', '/api/auth/login?x=/health', '/api/md-pay/redeem']) {
      expect((await request(app).get(url)).status).toBe(403);
    }
  });

  it('只开 CF_ONLY 没配密钥：不生效，避免全站打不开', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await request(makeApp({ secret: '', only: true })).get('/api/posts')).status).toBe(200);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('server.js 里排在封禁和限流前面', () => {
    const source = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf8');
    expect(source.indexOf('createCloudflareOrigin()')).toBeGreaterThan(0);
    expect(source.indexOf('createCloudflareOrigin()')).toBeLessThan(source.indexOf('createIpBlock()'));
  });
});
